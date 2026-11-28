package api

import (
	"bytes"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"time"

	"pulsenoc/backend/internal/auth"
	"pulsenoc/backend/internal/models"
)

type FileEntry struct {
	Name        string    `json:"name"`
	Path        string    `json:"path"`
	IsDir       bool      `json:"isDir"`
	Size        int64     `json:"size"`
	ModTime     time.Time `json:"modTime"`
	Permissions string    `json:"permissions"`
	Owner       string    `json:"owner,omitempty"`
	Group       string    `json:"group,omitempty"`
	IsSymlink   bool      `json:"isSymlink"`
	SymlinkDest string    `json:"symlinkDest,omitempty"`
	IsSensitive bool      `json:"isSensitive"`
}

type DirectoryListingResponse struct {
	CurrentPath  string      `json:"currentPath"`
	ParentPath   string      `json:"parentPath"`
	Entries      []FileEntry `json:"entries"`
	TotalEntries int         `json:"totalEntries"`
}

type FileContentResponse struct {
	Path        string `json:"path"`
	Name        string `json:"name"`
	Size        int64  `json:"size"`
	IsBinary    bool   `json:"isBinary"`
	ContentType string `json:"contentType"`
	Content     string `json:"content,omitempty"`
	Truncated   bool   `json:"truncated"`
}

type FSHandler struct {
	hostRoot string
}

func NewFSHandler(configuredHostRoot string) *FSHandler {
	root := configuredHostRoot
	if root == "" {
		root = "/host/root"
	}
	// Fallback to local root "/" if /host/root doesn't exist (e.g. running outside Docker during dev)
	if _, err := os.Stat(root); os.IsNotExist(err) {
		root = "/"
	}
	return &FSHandler{hostRoot: filepath.Clean(root)}
}

// resolveHostPath validates and maps client logical path to container's physical host path
func (h *FSHandler) resolveHostPath(userPath string) (string, string, error) {
	trimmed := strings.TrimSpace(userPath)
	// Explicitly reject any directory traversal tokens
	if strings.Contains(trimmed, "..") {
		return "", "", fmt.Errorf("invalid path traversal attempt")
	}

	cleanLogical := path.Clean("/" + trimmed)
	physical := filepath.Join(h.hostRoot, filepath.FromSlash(cleanLogical))
	cleanPhysical := filepath.Clean(physical)

	// Ensure physical path does not escape the designated hostRoot
	if !strings.HasPrefix(cleanPhysical, h.hostRoot) {
		return "", "", fmt.Errorf("path outside host root boundary")
	}

	return cleanLogical, cleanPhysical, nil
}

// isSensitivePath checks for critical security credentials and secrets
func (h *FSHandler) isSensitivePath(logicalPath string) bool {
	lower := strings.ToLower(logicalPath)
	sensitivePatterns := []string{
		"/etc/shadow",
		"/etc/gshadow",
		"/etc/sudoers",
		"/etc/master.passwd",
		"id_rsa",
		"id_ed25519",
		"id_ecdsa",
		"id_dsa",
		".ssh/authorized_keys",
		".ssh/known_hosts",
	}

	for _, p := range sensitivePatterns {
		if strings.Contains(lower, p) {
			return true
		}
	}

	// Private key extensions
	if strings.HasSuffix(lower, ".key") || strings.HasSuffix(lower, ".pem") {
		if strings.Contains(lower, "ssh") || strings.Contains(lower, "tls") || strings.Contains(lower, "ssl") {
			return true
		}
	}

	return false
}

// ExploreDirectory lists folder contents with metadata and UNIX permissions
func (h *FSHandler) ExploreDirectory(w http.ResponseWriter, r *http.Request) {
	claims := auth.GetClaims(r.Context())
	if claims == nil || claims.Role != models.RoleAdmin {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "Admin privilege required for host filesystem access"})
		return
	}

	requestedPath := r.URL.Query().Get("path")
	if requestedPath == "" {
		requestedPath = "/"
	}

	cleanLogical, cleanPhysical, err := h.resolveHostPath(requestedPath)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}

	fileInfo, err := os.Stat(cleanPhysical)
	if err != nil {
		if os.IsNotExist(err) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "Directory not found"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": fmt.Sprintf("Failed to inspect directory: %v", err)})
		return
	}

	if !fileInfo.IsDir() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Specified path is not a directory"})
		return
	}

	entries, err := os.ReadDir(cleanPhysical)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": fmt.Sprintf("Failed to read directory: %v", err)})
		return
	}

	parentPath := path.Dir(cleanLogical)
	if parentPath == cleanLogical {
		parentPath = ""
	}

	fileEntries := make([]FileEntry, 0, len(entries))
	for _, entry := range entries {
		info, err := entry.Info()
		if err != nil {
			continue
		}

		entryLogicalPath := path.Join(cleanLogical, entry.Name())
		isSymlink := (info.Mode() & os.ModeSymlink) != 0
		symlinkTarget := ""
		if isSymlink {
			if target, err := os.Readlink(filepath.Join(cleanPhysical, entry.Name())); err == nil {
				symlinkTarget = target
			}
		}

		fe := FileEntry{
			Name:        entry.Name(),
			Path:        entryLogicalPath,
			IsDir:       entry.IsDir(),
			Size:        info.Size(),
			ModTime:     info.ModTime(),
			Permissions: info.Mode().String(),
			IsSymlink:   isSymlink,
			SymlinkDest: symlinkTarget,
			IsSensitive: h.isSensitivePath(entryLogicalPath),
		}

		// Extract UNIX UID/GID if available
		if stat, ok := info.Sys().(*syscall.Stat_t); ok {
			fe.Owner = fmt.Sprintf("%d", stat.Uid)
			fe.Group = fmt.Sprintf("%d", stat.Gid)
		}

		fileEntries = append(fileEntries, fe)
	}

	// Sort folders first, then alphabetical by name
	sort.Slice(fileEntries, func(i, j int) bool {
		if fileEntries[i].IsDir != fileEntries[j].IsDir {
			return fileEntries[i].IsDir
		}
		return strings.ToLower(fileEntries[i].Name) < strings.ToLower(fileEntries[j].Name)
	})

	writeJSON(w, http.StatusOK, DirectoryListingResponse{
		CurrentPath:  cleanLogical,
		ParentPath:   parentPath,
		Entries:      fileEntries,
		TotalEntries: len(fileEntries),
	})
}

// ReadFileContent opens text/log/config files for in-app preview
func (h *FSHandler) ReadFileContent(w http.ResponseWriter, r *http.Request) {
	claims := auth.GetClaims(r.Context())
	if claims == nil || claims.Role != models.RoleAdmin {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "Admin privilege required for host filesystem access"})
		return
	}

	requestedPath := r.URL.Query().Get("path")
	if requestedPath == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Path parameter is required"})
		return
	}

	cleanLogical, cleanPhysical, err := h.resolveHostPath(requestedPath)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}

	if h.isSensitivePath(cleanLogical) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "Access to sensitive system credential or key file is restricted"})
		return
	}

	fileInfo, err := os.Stat(cleanPhysical)
	if err != nil {
		if os.IsNotExist(err) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "File not found"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": fmt.Sprintf("Failed to inspect file: %v", err)})
		return
	}

	if fileInfo.IsDir() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Specified path is a directory, not a readable file"})
		return
	}

	file, err := os.Open(cleanPhysical)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": fmt.Sprintf("Failed to open file: %v", err)})
		return
	}
	defer file.Close()

	// Max 2MB preview limit
	const maxPreviewBytes = 2 * 1024 * 1024
	buf := make([]byte, maxPreviewBytes)
	n, err := file.Read(buf)
	if err != nil && err != io.EOF {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": fmt.Sprintf("Failed to read file: %v", err)})
		return
	}
	contentBytes := buf[:n]

	// Determine content type and check for binary
	contentType := http.DetectContentType(contentBytes)
	isBinary := isBinaryContent(contentBytes)

	resp := FileContentResponse{
		Path:        cleanLogical,
		Name:        fileInfo.Name(),
		Size:        fileInfo.Size(),
		IsBinary:    isBinary,
		ContentType: contentType,
		Truncated:   fileInfo.Size() > maxPreviewBytes,
	}

	if !isBinary {
		resp.Content = string(contentBytes)
	}

	writeJSON(w, http.StatusOK, resp)
}

// DownloadFile streams the requested file to the client as an attachment
func (h *FSHandler) DownloadFile(w http.ResponseWriter, r *http.Request) {
	claims := auth.GetClaims(r.Context())
	if claims == nil || claims.Role != models.RoleAdmin {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "Admin privilege required for host filesystem access"})
		return
	}

	requestedPath := r.URL.Query().Get("path")
	if requestedPath == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Path parameter is required"})
		return
	}

	cleanLogical, cleanPhysical, err := h.resolveHostPath(requestedPath)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}

	if h.isSensitivePath(cleanLogical) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "Access to sensitive system credential or key file is restricted"})
		return
	}

	fileInfo, err := os.Stat(cleanPhysical)
	if err != nil {
		if os.IsNotExist(err) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "File not found"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": fmt.Sprintf("Failed to inspect file: %v", err)})
		return
	}

	if fileInfo.IsDir() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Cannot download a directory directly"})
		return
	}

	file, err := os.Open(cleanPhysical)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": fmt.Sprintf("Failed to open file: %v", err)})
		return
	}
	defer file.Close()

	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", fileInfo.Name()))
	w.Header().Set("Content-Type", "application/octet-stream")
	http.ServeContent(w, r, fileInfo.Name(), fileInfo.ModTime(), file)
}

// StreamRawFile streams the requested file inline for in-browser media and document rendering
func (h *FSHandler) StreamRawFile(w http.ResponseWriter, r *http.Request) {
	claims := auth.GetClaims(r.Context())
	if claims == nil || claims.Role != models.RoleAdmin {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "Admin privilege required for host filesystem access"})
		return
	}

	requestedPath := r.URL.Query().Get("path")
	if requestedPath == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Path parameter is required"})
		return
	}

	cleanLogical, cleanPhysical, err := h.resolveHostPath(requestedPath)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}

	if h.isSensitivePath(cleanLogical) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "Access to sensitive system credential or key file is restricted"})
		return
	}

	fileInfo, err := os.Stat(cleanPhysical)
	if err != nil {
		if os.IsNotExist(err) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "File not found"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": fmt.Sprintf("Failed to inspect file: %v", err)})
		return
	}

	if fileInfo.IsDir() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Cannot stream a directory"})
		return
	}

	const maxStreamBytes = 10 * 1024 * 1024 // 10MB limit for in-browser preview stream
	if fileInfo.Size() > maxStreamBytes {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "File exceeds maximum preview stream limit (10MB). Please download instead."})
		return
	}

	file, err := os.Open(cleanPhysical)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": fmt.Sprintf("Failed to open file: %v", err)})
		return
	}
	defer file.Close()

	ext := strings.ToLower(filepath.Ext(fileInfo.Name()))
	contentType := mime.TypeByExtension(ext)
	if contentType == "" {
		switch ext {
		case ".svg":
			contentType = "image/svg+xml"
		case ".json":
			contentType = "application/json"
		case ".md":
			contentType = "text/markdown; charset=utf-8"
		case ".csv":
			contentType = "text/csv; charset=utf-8"
		case ".tsv":
			contentType = "text/tab-separated-values; charset=utf-8"
		case ".log", ".conf", ".cfg", ".ini", ".service":
			contentType = "text/plain; charset=utf-8"
		default:
			buf := make([]byte, 512)
			n, _ := file.Read(buf)
			contentType = http.DetectContentType(buf[:n])
			file.Seek(0, io.SeekStart)
		}
	}

	w.Header().Set("Content-Disposition", fmt.Sprintf("inline; filename=%q", fileInfo.Name()))
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "private, max-age=60")
	http.ServeContent(w, r, fileInfo.Name(), fileInfo.ModTime(), file)
}

// isBinaryContent scans bytes for null chars to differentiate text from binary files
func isBinaryContent(b []byte) bool {
	checkLen := len(b)
	if checkLen > 512 {
		checkLen = 512
	}
	return bytes.IndexByte(b[:checkLen], 0) != -1
}
