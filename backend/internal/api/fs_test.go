package api

import (
	"context"
	"encoding/json"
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
	// Create subfolder and test files
	_ = os.Mkdir(filepath.Join(tempDir, "logs"), 0755)
	_ = os.WriteFile(filepath.Join(tempDir, "logs", "app.log"), []byte("log entry"), 0644)
	_ = os.WriteFile(filepath.Join(tempDir, "config.json"), []byte(`{"env":"prod"}`), 0644)

	handler := NewFSHandler(tempDir)

	// 1. Successful exploration by Admin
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
		t.Errorf("Expected 2 entries, got %d", resp.TotalEntries)
	}

	// Directories should be sorted first
	if !resp.Entries[0].IsDir || resp.Entries[0].Name != "logs" {
		t.Errorf("Expected first entry to be directory 'logs', got %+v", resp.Entries[0])
	}

	// 2. Forbidden for Operator role
	opReq := httptest.NewRequest("GET", "/api/fs/explore?path=/", nil).WithContext(createTestContext(models.RoleOperator))
	opW := httptest.NewRecorder()
	handler.ExploreDirectory(opW, opReq)

	if opW.Code != http.StatusForbidden {
		t.Errorf("Expected status 403 for operator, got %d", opW.Code)
	}

	// 3. Path traversal attack prevention
	badReq := httptest.NewRequest("GET", "/api/fs/explore?path=../../etc", nil).WithContext(createTestContext(models.RoleAdmin))
	badW := httptest.NewRecorder()
	handler.ExploreDirectory(badW, badReq)

	if badW.Code != http.StatusBadRequest {
		t.Errorf("Expected status 400 for traversal attempt, got %d", badW.Code)
	}
}

func TestFSHandler_ReadFileContent_And_SensitiveMasking(t *testing.T) {
	tempDir := t.TempDir()
	_ = os.Mkdir(filepath.Join(tempDir, "etc"), 0755)
	_ = os.WriteFile(filepath.Join(tempDir, "etc", "shadow"), []byte("root:$6$secret:19000:0:99999:7:::"), 0600)
	_ = os.WriteFile(filepath.Join(tempDir, "sample.txt"), []byte("Hello PulseNOC Telemetry"), 0644)

	handler := NewFSHandler(tempDir)

	// 1. Read normal text file
	req := httptest.NewRequest("GET", "/api/fs/read?path=/sample.txt", nil).WithContext(createTestContext(models.RoleAdmin))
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

	// 2. Sensitive file masking (/etc/shadow)
	shadowReq := httptest.NewRequest("GET", "/api/fs/read?path=/etc/shadow", nil).WithContext(createTestContext(models.RoleAdmin))
	shadowW := httptest.NewRecorder()
	handler.ReadFileContent(shadowW, shadowReq)

	if shadowW.Code != http.StatusForbidden {
		t.Errorf("Expected 403 Forbidden for /etc/shadow, got %d", shadowW.Code)
	}
}

func TestFSHandler_StreamRawFile(t *testing.T) {
	tempDir := t.TempDir()
	_ = os.WriteFile(filepath.Join(tempDir, "icon.svg"), []byte("<svg></svg>"), 0644)
	_ = os.Mkdir(filepath.Join(tempDir, "etc"), 0755)
	_ = os.WriteFile(filepath.Join(tempDir, "etc", "shadow"), []byte("secret"), 0600)

	handler := NewFSHandler(tempDir)

	// 1. Successful inline stream with dynamic MIME
	req := httptest.NewRequest("GET", "/api/fs/raw?path=/icon.svg", nil).WithContext(createTestContext(models.RoleAdmin))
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

	// 2. Sensitive file blocked
	sReq := httptest.NewRequest("GET", "/api/fs/raw?path=/etc/shadow", nil).WithContext(createTestContext(models.RoleAdmin))
	sW := httptest.NewRecorder()
	handler.StreamRawFile(sW, sReq)
	if sW.Code != http.StatusForbidden {
		t.Errorf("Expected 403 Forbidden, got %d", sW.Code)
	}

	// 3. Traversal blocked
	tReq := httptest.NewRequest("GET", "/api/fs/raw?path=../../etc/passwd", nil).WithContext(createTestContext(models.RoleAdmin))
	tW := httptest.NewRecorder()
	handler.StreamRawFile(tW, tReq)
	if tW.Code != http.StatusBadRequest {
		t.Errorf("Expected 400 Bad Request for traversal, got %d", tW.Code)
	}
}
