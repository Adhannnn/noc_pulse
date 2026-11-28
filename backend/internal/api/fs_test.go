package api

import (
	"bytes"
	"context"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"pulsenoc/backend/internal/auth"
	"pulsenoc/backend/internal/models"
)

func createTestContext(role models.UserRole) context.Context {
	claims := &auth.Claims{
		UserID: "usr-test-1",
		Email:  "admin@test.com",
		Role:   role,
	}
	return context.WithValue(context.Background(), auth.UserContextKey, claims)
}

func TestFSHandler_ExploreDirectory(t *testing.T) {
	tempDir := t.TempDir()
	// Create safe subfolders and unsafe folder
	_ = os.Mkdir(filepath.Join(tempDir, "home"), 0755)
	_ = os.Mkdir(filepath.Join(tempDir, "tmp"), 0755)
	_ = os.Mkdir(filepath.Join(tempDir, "bin"), 0755) // core OS dir (should be filtered)

	handler := NewFSHandler(tempDir)

	// 1. Successful exploration of / (should filter to home & tmp only)
	req := httptest.NewRequest("GET", "/api/fs/explore?path=/", nil).WithContext(createTestContext(models.RoleAdmin))
	w := httptest.NewRecorder()
	handler.ExploreDirectory(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected status 200, got %d. Body: %s", w.Code, w.Body.String())
	}

	var resp DirectoryListingResponse
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("Failed to parse JSON response: %v", err)
	}

	if resp.TotalEntries != 2 {
		t.Errorf("Expected 2 safe entries (home, tmp), got %d", resp.TotalEntries)
	}

	// 2. Exploration of unsafe directory (/bin) should be 403 Forbidden
	binReq := httptest.NewRequest("GET", "/api/fs/explore?path=/bin", nil).WithContext(createTestContext(models.RoleAdmin))
	binW := httptest.NewRecorder()
	handler.ExploreDirectory(binW, binReq)

	if binW.Code != http.StatusForbidden {
		t.Errorf("Expected status 403 for /bin, got %d", binW.Code)
	}

	// 3. Forbidden for Operator role
	opReq := httptest.NewRequest("GET", "/api/fs/explore?path=/", nil).WithContext(createTestContext(models.RoleOperator))
	opW := httptest.NewRecorder()
	handler.ExploreDirectory(opW, opReq)

	if opW.Code != http.StatusForbidden {
		t.Errorf("Expected status 403 for operator, got %d", opW.Code)
	}

	// 4. Path traversal attack prevention
	badReq := httptest.NewRequest("GET", "/api/fs/explore?path=../../etc", nil).WithContext(createTestContext(models.RoleAdmin))
	badW := httptest.NewRecorder()
	handler.ExploreDirectory(badW, badReq)

	if badW.Code != http.StatusBadRequest {
		t.Errorf("Expected status 400 for traversal attempt, got %d", badW.Code)
	}
}

func TestFSHandler_ReadFileContent_And_SensitiveMasking(t *testing.T) {
	tempDir := t.TempDir()
	_ = os.Mkdir(filepath.Join(tempDir, "home"), 0755)
	_ = os.WriteFile(filepath.Join(tempDir, "home", "sample.txt"), []byte("Hello PulseNOC Telemetry"), 0644)
	_ = os.Mkdir(filepath.Join(tempDir, "etc"), 0755)
	_ = os.WriteFile(filepath.Join(tempDir, "etc", "shadow"), []byte("root:$6$secret:19000:0:99999:7:::"), 0600)

	handler := NewFSHandler(tempDir)

	// 1. Read normal text file in /home
	req := httptest.NewRequest("GET", "/api/fs/read?path=/home/sample.txt", nil).WithContext(createTestContext(models.RoleAdmin))
	w := httptest.NewRecorder()
	handler.ReadFileContent(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var resp FileContentResponse
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("Failed to parse JSON: %v", err)
	}

	if resp.Content != "Hello PulseNOC Telemetry" || resp.IsBinary {
		t.Errorf("Unexpected content: %+v", resp)
	}

	// 2. Sensitive / shielded file masking (/etc/shadow)
	shadowReq := httptest.NewRequest("GET", "/api/fs/read?path=/etc/shadow", nil).WithContext(createTestContext(models.RoleAdmin))
	shadowW := httptest.NewRecorder()
	handler.ReadFileContent(shadowW, shadowReq)

	if shadowW.Code != http.StatusForbidden {
		t.Errorf("Expected 403 Forbidden for /etc/shadow, got %d", shadowW.Code)
	}
}

func TestFSHandler_StreamRawFile(t *testing.T) {
	tempDir := t.TempDir()
	_ = os.Mkdir(filepath.Join(tempDir, "home"), 0755)
	_ = os.WriteFile(filepath.Join(tempDir, "home", "icon.svg"), []byte("<svg></svg>"), 0644)

	handler := NewFSHandler(tempDir)

	// 1. Successful inline stream with dynamic MIME
	req := httptest.NewRequest("GET", "/api/fs/raw?path=/home/icon.svg", nil).WithContext(createTestContext(models.RoleAdmin))
	w := httptest.NewRecorder()
	handler.StreamRawFile(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("Expected 200, got %d: %s", w.Code, w.Body.String())
	}
	if w.Header().Get("Content-Type") != "image/svg+xml" {
		t.Errorf("Expected image/svg+xml, got %s", w.Header().Get("Content-Type"))
	}
	if w.Header().Get("Content-Disposition") != `inline; filename="icon.svg"` {
		t.Errorf("Expected inline disposition, got %s", w.Header().Get("Content-Disposition"))
	}
	if w.Body.String() != "<svg></svg>" {
		t.Errorf("Expected body <svg></svg>, got %s", w.Body.String())
	}
}

func TestFSHandler_Mutations(t *testing.T) {
	tempDir := t.TempDir()
	_ = os.Mkdir(filepath.Join(tempDir, "home"), 0755)
	_ = os.Mkdir(filepath.Join(tempDir, "etc"), 0755)

	handler := NewFSHandler(tempDir)

	// 1. Create file inside safe directory (/home)
	createBody := []byte(`{"parentPath":"/home","name":"notes.txt","isDir":false}`)
	createReq := httptest.NewRequest("POST", "/api/fs/create", bytes.NewReader(createBody)).WithContext(createTestContext(models.RoleAdmin))
	createW := httptest.NewRecorder()
	handler.CreateItem(createW, createReq)

	if createW.Code != http.StatusCreated {
		t.Fatalf("Expected 201 Created, got %d: %s", createW.Code, createW.Body.String())
	}

	// 2. Create file in unsafe directory (/etc) should fail with 403
	unsafeBody := []byte(`{"parentPath":"/etc","name":"hack.sh","isDir":false}`)
	unsafeReq := httptest.NewRequest("POST", "/api/fs/create", bytes.NewReader(unsafeBody)).WithContext(createTestContext(models.RoleAdmin))
	unsafeW := httptest.NewRecorder()
	handler.CreateItem(unsafeW, unsafeReq)

	if unsafeW.Code != http.StatusForbidden {
		t.Errorf("Expected 403 Forbidden for unsafe write, got %d", unsafeW.Code)
	}

	// 3. Rename file in safe directory
	renameBody := []byte(`{"oldPath":"/home/notes.txt","newName":"todos.txt"}`)
	renameReq := httptest.NewRequest("POST", "/api/fs/rename", bytes.NewReader(renameBody)).WithContext(createTestContext(models.RoleAdmin))
	renameW := httptest.NewRecorder()
	handler.RenameItem(renameW, renameReq)

	if renameW.Code != http.StatusOK {
		t.Fatalf("Expected 200 OK for rename, got %d: %s", renameW.Code, renameW.Body.String())
	}

	// 4. Delete file in safe directory
	delReq := httptest.NewRequest("DELETE", "/api/fs/delete?path=/home/todos.txt", nil).WithContext(createTestContext(models.RoleAdmin))
	delW := httptest.NewRecorder()
	handler.DeleteItem(delW, delReq)

	if delW.Code != http.StatusOK {
		t.Fatalf("Expected 200 OK for delete, got %d: %s", delW.Code, delW.Body.String())
	}

	// 5. Attempting to delete safe zone root (/home) should be blocked with 403
	rootDelReq := httptest.NewRequest("DELETE", "/api/fs/delete?path=/home", nil).WithContext(createTestContext(models.RoleAdmin))
	rootDelW := httptest.NewRecorder()
	handler.DeleteItem(rootDelW, rootDelReq)

	if rootDelW.Code != http.StatusForbidden {
		t.Errorf("Expected 403 Forbidden when deleting /home root, got %d", rootDelW.Code)
	}

	// 6. Upload file using targetDir parameter
	var b1 bytes.Buffer
	w1 := multipart.NewWriter(&b1)
	_ = w1.WriteField("targetDir", "/home")
	part1, _ := w1.CreateFormFile("file", "upload1.txt")
	_, _ = part1.Write([]byte("upload via targetDir"))
	_ = w1.Close()

	uploadReq1 := httptest.NewRequest("POST", "/api/fs/upload", &b1).WithContext(createTestContext(models.RoleAdmin))
	uploadReq1.Header.Set("Content-Type", w1.FormDataContentType())
	uploadW1 := httptest.NewRecorder()
	handler.UploadFile(uploadW1, uploadReq1)

	if uploadW1.Code != http.StatusOK {
		t.Fatalf("Expected 200 OK for upload via targetDir, got %d: %s", uploadW1.Code, uploadW1.Body.String())
	}

	// 7. Upload file using parentPath parameter
	var b2 bytes.Buffer
	w2 := multipart.NewWriter(&b2)
	_ = w2.WriteField("parentPath", "/home")
	part2, _ := w2.CreateFormFile("file", "upload2.txt")
	_, _ = part2.Write([]byte("upload via parentPath"))
	_ = w2.Close()

	uploadReq2 := httptest.NewRequest("POST", "/api/fs/upload", &b2).WithContext(createTestContext(models.RoleAdmin))
	uploadReq2.Header.Set("Content-Type", w2.FormDataContentType())
	uploadW2 := httptest.NewRecorder()
	handler.UploadFile(uploadW2, uploadReq2)

	if uploadW2.Code != http.StatusOK {
		t.Fatalf("Expected 200 OK for upload via parentPath, got %d: %s", uploadW2.Code, uploadW2.Body.String())
	}
}
