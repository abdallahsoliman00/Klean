package store

import (
	"database/sql"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"klean/backend/internal/files"
)

// The schema as it was before tools: no parts column, no artifacts, no settings.
const oldSchema = `
CREATE TABLE providers (id TEXT PRIMARY KEY, name TEXT NOT NULL, base_url TEXT NOT NULL, api_key TEXT, created_at INTEGER NOT NULL);
CREATE TABLE chats (
    id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT 'New chat',
    provider_id TEXT REFERENCES providers(id) ON DELETE SET NULL, model TEXT,
    system_prompt TEXT NOT NULL DEFAULT '', temperature REAL NOT NULL DEFAULT 0.7,
    context_window INTEGER NOT NULL DEFAULT 8192, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
CREATE TABLE messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
    chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')), content TEXT NOT NULL,
    model TEXT, stopped INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
INSERT INTO chats (id, title, created_at, updated_at) VALUES ('c1', 'Old chat', 1, 1);
INSERT INTO messages (id, chat_id, role, content, created_at) VALUES ('m1', 'c1', 'user', 'hello', 1);
INSERT INTO messages (id, chat_id, role, content, model, created_at) VALUES ('m2', 'c1', 'assistant', 'hi there', 'gpt', 2);
`

func TestOldDatabaseIsMigrated(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")
	raw, err := sql.Open("sqlite", "file:"+path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := raw.Exec(oldSchema); err != nil {
		t.Fatal(err)
	}
	raw.Close()

	// Opening twice checks the migration is safe to repeat.
	for i := 0; i < 2; i++ {
		db, err := Open(path)
		if err != nil {
			t.Fatalf("open %d: %v", i, err)
		}
		msgs, err := db.Messages("c1")
		if err != nil || len(msgs) != 2+i || msgs[1].Content != "hi there" || msgs[1].Parts != nil {
			t.Fatalf("open %d: old messages: %+v, %v", i, msgs, err)
		}
		parts := []Part{{Type: PartText, Text: "new"}}
		if m, err := db.AddMessage("c1", "assistant", "new", "m", false, parts); err != nil || len(m.Parts) != 1 {
			t.Fatalf("open %d: adding a message with parts: %v", i, err)
		}
		if _, err := db.CreateArtifact("c1", "t", "code", "go", "x"); err != nil {
			t.Fatalf("open %d: artifacts table: %v", i, err)
		}
		if err := db.SetSetting("k", "v"); err != nil {
			t.Fatalf("open %d: settings table: %v", i, err)
		}
		db.Close()
	}
}

func TestArtifactVersions(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.db")
	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	c, _ := db.CreateChat(NewChat{})
	a, err := db.CreateArtifact(c.ID, "one", "code", "go", "v1")
	if err != nil {
		t.Fatal(err)
	}
	title := "two"
	if _, err := db.UpdateArtifact(c.ID, a.ID, "v2", &title); err != nil {
		t.Fatal(err)
	}
	vs, err := db.ArtifactVersions(a.ID)
	if err != nil || len(vs) != 2 || *vs[0] != (ArtifactVersion{1, "one", "v1", nil, a.CreatedAt}) ||
		vs[1].Version != 2 || vs[1].Title != "two" || vs[1].Content != "v2" {
		t.Fatalf("versions: %+v, %v", vs, err)
	}
	if lib, err := db.LibraryArtifacts(); err != nil || len(lib) != 1 || lib[0].ChatTitle != c.Title || lib[0].Version != 2 {
		t.Fatalf("library: %+v, %v", lib, err)
	}

	// An artifact from before version history gets its current version on open.
	if _, err := db.sql.Exec("DELETE FROM artifact_versions"); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if db, err = Open(path); err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if vs, err := db.ArtifactVersions(a.ID); err != nil || len(vs) != 1 || vs[0].Version != 2 || vs[0].Content != "v2" {
		t.Fatalf("backfilled versions: %+v, %v", vs, err)
	}

	// Deleting the artifact, or the chat it is in, takes it out of both lists.
	if _, err := db.DeleteArtifact(a.ID); err != nil {
		t.Fatal(err)
	}
	if vs, err := db.ArtifactVersions(a.ID); err != nil || len(vs) != 0 {
		t.Fatalf("versions of a deleted artifact: %+v, %v", vs, err)
	}
	if _, err := db.CreateArtifact(c.ID, "t", "code", "go", "x"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.DeleteChat(c.ID); err != nil {
		t.Fatal(err)
	}
	if lib, err := db.LibraryArtifacts(); err != nil || len(lib) != 0 {
		t.Fatalf("library after deleting the chat: %+v, %v", lib, err)
	}
}

func TestPartsRoundTrip(t *testing.T) {
	db, err := Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	c, _ := db.CreateChat(NewChat{Temperature: 0.7, ContextWindow: 8192})
	parts := []Part{
		{Type: PartText, Text: "Looking."},
		{Type: PartTool, ID: "call_1", Name: "web_search", Args: json.RawMessage(`{"query":"go"}`), Status: StatusDone,
			Result: json.RawMessage(`{"query":"go","results":[]}`), Output: "for the model only"},
		{Type: PartTool, ID: "call_2", Name: "ask_user", Args: json.RawMessage(`{"question":"?"}`), Status: StatusPending},
		{Type: PartTool, ID: "call_3", Name: "fetch_page", Status: StatusError, Error: "nope", Output: "Error: nope"},
	}
	m, err := db.AddMessage(c.ID, "assistant", "Looking.", "m", false, parts)
	if err != nil {
		t.Fatal(err)
	}
	// The database keeps the output; the browser JSON leaves it out.
	if m.Parts[1].Output != "for the model only" || string(m.Parts[1].Result) != `{"query":"go","results":[]}` {
		t.Fatalf("read back: %+v", m.Parts[1])
	}
	b, _ := json.Marshal(m)
	want := `"parts":[{"type":"text","text":"Looking."},` +
		`{"type":"tool","id":"call_1","name":"web_search","args":{"query":"go"},"status":"done","result":{"query":"go","results":[]}},` +
		`{"type":"tool","id":"call_2","name":"ask_user","args":{"question":"?"},"status":"pending","result":null},` +
		`{"type":"tool","id":"call_3","name":"fetch_page","args":{},"status":"error","result":null,"error":"nope"}]`
	if !strings.Contains(string(b), want) {
		t.Fatalf("browser JSON:\n%s", b)
	}
	// Deleting the chat for good takes its artifacts along.
	if _, err := db.CreateArtifact(c.ID, "t", "html", "", "<p>"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.sql.Exec("DELETE FROM chats WHERE id = ?", c.ID); err != nil {
		t.Fatal(err)
	}
	if left, _ := db.Artifacts(c.ID); len(left) != 0 {
		t.Fatalf("artifacts outlived their chat: %+v", left)
	}
}

func TestReplaceTitleKeepsARename(t *testing.T) {
	db, err := Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	c, err := db.CreateChat(NewChat{Title: "provisional"})
	if err != nil {
		t.Fatal(err)
	}
	if changed, err := db.ReplaceTitle(c.ID, "provisional", "summary"); err != nil || !changed {
		t.Fatalf("replace: %v %v", changed, err)
	}
	// The title is no longer the provisional one, as after a rename.
	if changed, err := db.ReplaceTitle(c.ID, "provisional", "late summary"); err != nil || changed {
		t.Fatalf("replaced a title that had changed: %v %v", changed, err)
	}
	if got, _ := db.GetChat(c.ID); got.Title != "summary" {
		t.Fatalf("title: %q", got.Title)
	}
}

func TestDeletingProviderClearsPresets(t *testing.T) {
	db, err := Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	p, err := db.CreateProvider("P", "http://x", "")
	if err != nil {
		t.Fatal(err)
	}
	model := "m"
	preset, err := db.CreatePreset("Mine", ChatConfig{ProviderID: &p.ID, Model: &model, Temperature: 1, ContextWindow: 4096})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.DeleteProvider(p.ID); err != nil {
		t.Fatal(err)
	}
	got, err := db.GetPreset(preset.ID)
	if err != nil || got.ProviderID != nil || got.Model == nil || *got.Model != "m" {
		t.Fatalf("preset after provider delete: %+v %v", got, err)
	}
}

// An edit moves the images and files to the message that replaces the edited
// one, and images go with their message when it is deleted.
func TestReplaceFromKeepsImages(t *testing.T) {
	db, err := Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	c, _ := db.CreateChat(NewChat{})
	first, err := db.AddUserMessage(c.ID, "look", []NewImage{{"image/png", []byte("one")}, {"image/gif", []byte("two")}},
		[]File{{"notes.md", "# hi"}}, nil)
	if err != nil || len(first.Images) != 2 || first.Images[1].MediaType != "image/gif" || len(first.Files) != 1 {
		t.Fatalf("add: %+v %v", first, err)
	}
	if _, err := db.AddMessage(c.ID, "assistant", "a cat", "m", false, nil); err != nil {
		t.Fatal(err)
	}
	edited, err := db.ReplaceFrom(c.ID, first.ID, "look closer")
	if err != nil || edited == nil || edited.ID == first.ID || edited.Content != "look closer" {
		t.Fatalf("replace: %+v %v", edited, err)
	}
	if len(edited.Images) != 2 || edited.Images[0].ID != first.Images[0].ID || edited.Images[1].ID != first.Images[1].ID {
		t.Fatalf("images after edit: %+v, were %+v", edited.Images, first.Images)
	}
	msgs, _ := db.Messages(c.ID)
	if len(msgs) != 1 || len(msgs[0].Images) != 2 || len(msgs[0].Files) != 1 || msgs[0].Files[0] != (File{"notes.md", "# hi"}) {
		t.Fatalf("messages after edit: %+v", msgs)
	}
	data, _ := db.ChatImageData(c.ID)
	if img, _ := db.GetImage(first.Images[1].ID); img == nil || string(img.Data) != "two" || string(data[first.Images[0].ID]) != "one" {
		t.Fatalf("image bytes: %+v %v", img, data)
	}
	if missing, err := db.ReplaceFrom(c.ID, "nope", "x"); missing != nil || err != nil {
		t.Fatalf("replacing a missing message: %+v %v", missing, err)
	}

	// A second message's images go when an edit of the first removes it.
	second, _ := db.AddUserMessage(c.ID, "", []NewImage{{"image/png", []byte("three")}}, nil, nil)
	if _, err := db.ReplaceFrom(c.ID, edited.ID, "start over"); err != nil {
		t.Fatal(err)
	}
	if img, _ := db.GetImage(second.Images[0].ID); img != nil {
		t.Fatal("image outlived its message")
	}
}

func TestUploadsAndOutputVersions(t *testing.T) {
	db, err := Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	c, _ := db.CreateChat(NewChat{})
	up1, _ := db.CreateUpload("budget.xlsx", "x", []byte("one"))
	up2, _ := db.CreateUpload("budget.xlsx", "x", []byte("two"))
	first, err := db.AddUserMessage(c.ID, "", nil, nil, []string{up1.ID})
	if err != nil || len(first.Uploads) != 1 || first.Uploads[0].SandboxName != "budget.xlsx" {
		t.Fatalf("first: %+v %v", first, err)
	}
	if _, err := db.AddUserMessage(c.ID, "again", nil, nil, []string{up1.ID}); err != ErrUploadUnavailable {
		t.Fatalf("reused upload: %v", err)
	}
	second, _ := db.AddUserMessage(c.ID, "", nil, nil, []string{up2.ID})
	if second.Uploads[0].SandboxName != "budget (2).xlsx" {
		t.Fatalf("second name: %+v", second.Uploads)
	}

	// a file artifact made in reply to the first message, and a version added in reply to the second
	info := files.NewInfo("a.zip", 3, "")
	a, err := db.CreateArtifactWith(c.ID, "a.zip", ArtifactContent{Kind: "file", File: &info, Data: []byte("v1!")})
	if err != nil || a.File == nil || a.File.Name != "a.zip" {
		t.Fatalf("create: %+v %v", a, err)
	}
	_ = db.SetOutputArtifact(c.ID, "a.zip", a.ID)
	if _, err := db.AddMessage(c.ID, "assistant", "ok", "m", false, nil); err != nil {
		t.Fatal(err)
	}
	third, _ := db.AddUserMessage(c.ID, "more", nil, nil, nil)
	if _, err := db.ReviseArtifact(c.ID, a.ID, nil, ArtifactContent{File: &info, Data: []byte("v2!")}); err != nil {
		t.Fatal(err)
	}
	if b, err := db.ArtifactBlob(a.ID, 0); err != nil || string(b.Data) != "v2!" {
		t.Fatalf("current blob: %+v %v", b, err)
	}
	if b, _ := db.ArtifactBlob(a.ID, 1); string(b.Data) != "v1!" {
		t.Fatalf("v1 blob: %+v", b)
	}
	if id, _ := db.OutputArtifact(c.ID, "a.zip"); id != a.ID {
		t.Fatalf("output map: %q", id)
	}

	// editing the third message drops the version its reply added, and the artifact goes back to v1
	if _, err := db.ReplaceFrom(c.ID, third.ID, "less"); err != nil {
		t.Fatal(err)
	}
	if got, _ := db.Artifact(a.ID); got == nil || got.Version != 1 {
		t.Fatalf("after edit: %+v", got)
	}
	if b, _ := db.ArtifactBlob(a.ID, 2); b != nil {
		t.Fatal("v2's blob is still there")
	}
	// deleting the artifact forgets the output path
	_, _ = db.DeleteArtifact(a.ID)
	if id, _ := db.OutputArtifact(c.ID, "a.zip"); id != "" {
		t.Fatalf("output map after delete: %q", id)
	}
}

// Skills saved before version history get their current state as version 1.
func TestOldSkillsGetAFirstVersion(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")
	raw, err := sql.Open("sqlite", "file:"+path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := raw.Exec(`CREATE TABLE skills (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
		description TEXT NOT NULL, instructions TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
		INSERT INTO skills VALUES ('s1', 'tone', 'd', 'Be warm.', 1, 1);`); err != nil {
		t.Fatal(err)
	}
	raw.Close()
	for i := 0; i < 2; i++ {
		db, err := Open(path)
		if err != nil {
			t.Fatalf("open %d: %v", i, err)
		}
		sk, err := db.GetSkill("s1")
		if err != nil || sk.Version != 1 {
			t.Fatalf("open %d: skill: %+v, %v", i, sk, err)
		}
		versions, err := db.SkillVersions("s1")
		if err != nil || len(versions) != 1 || versions[0].Instructions != "Be warm." || versions[0].Source != "user" {
			t.Fatalf("open %d: versions: %+v, %v", i, versions, err)
		}
		db.Close()
	}
}
