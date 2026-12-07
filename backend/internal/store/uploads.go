package store

import (
	"database/sql"
	"errors"

	"klean/backend/internal/config"
	"klean/backend/internal/files"
)

// Upload is a document the user attached for the sandbox, as the browser
// sees it. The bytes are served separately, by id.
type Upload struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	MediaType string `json:"mediaType"`
	Size      int    `json:"size"`
	// SandboxName is its file name in the sandbox's uploads folder: Name,
	// or Name with a number when the chat already had an upload called that.
	SandboxName string `json:"-"`
}

// ErrUploadUnavailable: an upload id is unknown, or was sent with another message.
var ErrUploadUnavailable = errors.New("upload unavailable")

// CreateUpload saves a document that isn't attached to a message yet, and
// deletes those that were never attached within config.UploadRetention.
func (d *DB) CreateUpload(name, mediaType string, data []byte) (*Upload, error) {
	cutoff := NowMs() - config.UploadRetention.Milliseconds()
	if _, err := d.sql.Exec("DELETE FROM uploads WHERE message_id IS NULL AND created_at < ?", cutoff); err != nil {
		return nil, err
	}
	u := &Upload{ID: newID(), Name: name, MediaType: mediaType, Size: len(data)}
	_, err := d.sql.Exec("INSERT INTO uploads (id, name, media_type, size, data, created_at) VALUES (?,?,?,?,?,?)",
		u.ID, u.Name, u.MediaType, u.Size, data, NowMs())
	return u, err
}

// GetUpload returns the upload and its bytes, or nil, nil when there is none.
func (d *DB) GetUpload(id string) (*Upload, []byte, error) {
	var u Upload
	var data []byte
	err := d.sql.QueryRow("SELECT id, name, sandbox_name, media_type, size, data FROM uploads WHERE id = ?", id).
		Scan(&u.ID, &u.Name, &u.SandboxName, &u.MediaType, &u.Size, &data)
	if err == sql.ErrNoRows {
		return nil, nil, nil
	}
	return &u, data, err
}

// attachUploads gives the uploads to a new message, in order, and names
// each in the sandbox so that no two of the chat's uploads share a name.
func attachUploads(tx *sql.Tx, chatID, messageID string, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	existing, err := queryUploads(tx, "chat_id = ? AND message_id IS NOT NULL", chatID)
	if err != nil {
		return err
	}
	taken := map[string]bool{}
	for _, list := range existing {
		for _, u := range list {
			taken[u.SandboxName] = true
		}
	}
	for i, id := range ids {
		var name string
		err := tx.QueryRow("SELECT name FROM uploads WHERE id = ? AND message_id IS NULL", id).Scan(&name)
		if err == sql.ErrNoRows {
			return ErrUploadUnavailable
		}
		if err != nil {
			return err
		}
		sandboxName := files.Unique(name, func(n string) bool { return taken[n] })
		taken[sandboxName] = true
		if _, err := tx.Exec("UPDATE uploads SET message_id = ?, chat_id = ?, sandbox_name = ?, position = ? WHERE id = ?",
			messageID, chatID, sandboxName, i, id); err != nil {
			return err
		}
	}
	return nil
}

// queryUploads lists the uploads matching where, in order, by the id of their message.
func queryUploads(q queryer, where string, args ...any) (map[string][]Upload, error) {
	rows, err := q.Query("SELECT message_id, id, name, sandbox_name, media_type, size FROM uploads WHERE "+where+
		" ORDER BY position", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]Upload{}
	for rows.Next() {
		var messageID string
		var u Upload
		if err := rows.Scan(&messageID, &u.ID, &u.Name, &u.SandboxName, &u.MediaType, &u.Size); err != nil {
			return nil, err
		}
		out[messageID] = append(out[messageID], u)
	}
	return out, rows.Err()
}

// ChatUploads lists every upload sent in the chat, oldest message first.
func (d *DB) ChatUploads(chatID string) ([]Upload, error) {
	rows, err := d.sql.Query(`SELECT u.id, u.name, u.sandbox_name, u.media_type, u.size FROM uploads u
		JOIN messages m ON m.id = u.message_id WHERE u.chat_id = ? ORDER BY m.seq, u.position`, chatID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Upload
	for rows.Next() {
		var u Upload
		if err := rows.Scan(&u.ID, &u.Name, &u.SandboxName, &u.MediaType, &u.Size); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

// MessageUploads lists the uploads of one message.
func (d *DB) MessageUploads(messageID string) ([]Upload, error) {
	uploads, err := queryUploads(d.sql, "message_id = ?", messageID)
	return uploads[messageID], err
}
