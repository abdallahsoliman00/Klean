package server

import (
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path"
	"strconv"

	"klean/backend/internal/config"
	"klean/backend/internal/files"
	"klean/backend/internal/store"
)

// createUploads saves documents for the sandbox (POST /api/uploads): up to
// config.MaxUploadsPerMessage files in "file" fields of a multipart form.
// They wait, unattached, for a message to carry them. Nothing is saved when
// any of them is refused.
func (s *Server) createUploads(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, config.MaxUploadBody)
	docs, err := readUploads(r)
	if err != nil {
		reply(w, 0, nil, err)
		return
	}
	out := make([]*store.Upload, 0, len(docs))
	for _, d := range docs {
		u, err := s.db.CreateUpload(d.name, files.MediaType(d.name), d.data)
		if err != nil {
			reply(w, 0, nil, err)
			return
		}
		out = append(out, u)
	}
	reply(w, http.StatusCreated, out, nil)
}

type uploadedDoc struct {
	name string
	data []byte
}

const uploadTypesHelp = "Only Word (.docx), Excel (.xlsx), PowerPoint (.pptx), PDF and CSV files can be attached."

// readUploads reads and checks the form's files.
func readUploads(r *http.Request) ([]uploadedDoc, error) {
	mr, err := r.MultipartReader()
	if err != nil {
		return nil, errorf(http.StatusUnprocessableEntity, "Send the files as multipart/form-data.")
	}
	var docs []uploadedDoc
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, uploadReadError(err)
		}
		if part.FormName() != "file" {
			continue
		}
		if len(docs) == config.MaxUploadsPerMessage {
			return nil, errorf(http.StatusUnprocessableEntity, "At most %d documents can be uploaded at once.", config.MaxUploadsPerMessage)
		}
		name := cleanFileName(part.FileName(), fmt.Sprintf("document-%d", len(docs)+1))
		data, err := io.ReadAll(io.LimitReader(part, config.MaxUploadBytes+1))
		if err != nil {
			return nil, uploadReadError(err)
		}
		if len(data) > config.MaxUploadBytes {
			return nil, errorf(http.StatusRequestEntityTooLarge, "%s is larger than %d MB.", name, config.MaxUploadBytes>>20)
		}
		if !files.CheckUpload(name, data) {
			return nil, errorf(http.StatusUnprocessableEntity, "%s can't be attached. %s", name, uploadTypesHelp)
		}
		docs = append(docs, uploadedDoc{name, data})
	}
	if len(docs) == 0 {
		return nil, errorf(http.StatusUnprocessableEntity, "No files were sent.")
	}
	return docs, nil
}

func uploadReadError(err error) error {
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		return errorf(http.StatusRequestEntityTooLarge, "The upload is too large: a document may be at most %d MB.", config.MaxUploadBytes>>20)
	}
	return errorf(http.StatusUnprocessableEntity, "The files couldn't be read: %v", err)
}

// getUpload serves an upload's bytes as a download.
func (s *Server) getUpload(w http.ResponseWriter, r *http.Request) {
	u, data, err := s.db.GetUpload(r.PathValue("id"))
	if err != nil || u == nil {
		reply(w, 0, nil, orNotFound(err, "Upload not found."))
		return
	}
	serveBytes(w, u.MediaType, u.Name, data, "")
}

// serveBytes sends stored bytes: as a download named name, or inline when
// name is "". They never run as a page on Klean's origin: the type is kept
// to the stored one, and the response is sandboxed. cache is the
// Cache-Control header ("" for none).
func serveBytes(w http.ResponseWriter, mediaType, name string, data []byte, cache string) {
	h := w.Header()
	h.Set("Content-Type", mediaType)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'")
	if name != "" {
		h.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	}
	if cache != "" {
		h.Set("Cache-Control", cache)
	}
	_, _ = w.Write(data)
}

// artifactBlob reads the file artifact at the version the query asks for (the current one by
// default), and the Cache-Control it may be served with.
func (s *Server) artifactBlob(r *http.Request) (*store.Blob, string, error) {
	version, cache := 0, "no-cache"
	if v := r.URL.Query().Get("version"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return nil, "", errorf(http.StatusUnprocessableEntity, "version must be a positive number.")
		}
		version, cache = n, config.FileCacheControl
	}
	b, err := s.db.ArtifactBlob(r.PathValue("id"), version)
	if err != nil || b == nil || b.File == nil {
		return nil, "", orNotFound(err, "That artifact has no file at that version.")
	}
	return b, cache, nil
}

// artifactFile serves a file artifact's file, as a download.
func (s *Server) artifactFile(w http.ResponseWriter, r *http.Request) {
	b, cache, err := s.artifactBlob(r)
	if err != nil {
		reply(w, 0, nil, err)
		return
	}
	serveBytes(w, b.File.MediaType, path.Base(b.File.Name), b.Data, cache)
}

// artifactPreview serves what the panel shows of a file artifact: the file
// itself for a PDF or an image, the SheetPreview JSON for a sheet.
func (s *Server) artifactPreview(w http.ResponseWriter, r *http.Request) {
	b, cache, err := s.artifactBlob(r)
	if err == nil && b.File.Preview == nil {
		err = errorf(http.StatusNotFound, "This file has no preview.")
	}
	if err != nil {
		reply(w, 0, nil, err)
		return
	}
	if *b.File.Preview == config.PreviewSheet {
		serveBytes(w, "application/json", "", b.Preview, cache)
		return
	}
	serveBytes(w, b.File.MediaType, "", b.Data, cache)
}
