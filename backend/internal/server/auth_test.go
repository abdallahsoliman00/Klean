package server_test

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"klean/backend/internal/config"
	"klean/backend/internal/server"
	"klean/backend/internal/store"
)

const testToken = "secret-token"

// tokenServer is a server that needs testToken, and a client that keeps cookies
// but doesn't follow redirects.
func tokenServer(t *testing.T, opts ...server.Option) *httptest.Server {
	t.Helper()
	db, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	srv := server.New(db, nil, "*", append(opts, server.WithToken(testToken))...)
	api := httptest.NewServer(srv)
	t.Cleanup(func() { api.Close(); srv.Close(); db.Close() })
	return api
}

func status(t *testing.T, req *http.Request) int {
	t.Helper()
	res, err := (&http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}).Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

func TestTokenRequired(t *testing.T) {
	api := tokenServer(t)
	get := func(path string, edit func(*http.Request)) int {
		req, _ := http.NewRequest("GET", api.URL+path, nil)
		if edit != nil {
			edit(req)
		}
		return status(t, req)
	}
	cookie := func(value string) func(*http.Request) {
		return func(r *http.Request) { r.AddCookie(&http.Cookie{Name: config.TokenCookie, Value: value}) }
	}

	cases := []struct {
		name string
		path string
		edit func(*http.Request)
		want int
	}{
		{"health stays open", "/api/health", nil, 200},
		{"no token", "/api/chats", nil, 401},
		{"no token for a page", "/", nil, 401},
		{"bearer", "/api/chats", func(r *http.Request) { r.Header.Set("Authorization", "Bearer "+testToken) }, 200},
		{"wrong bearer", "/api/chats", func(r *http.Request) { r.Header.Set("Authorization", "Bearer nope") }, 401},
		{"cookie", "/api/chats", cookie(testToken), 200},
		{"wrong cookie", "/api/chats", cookie("nope"), 401},
		{"cookie from own page", "/api/chats", func(r *http.Request) {
			cookie(testToken)(r)
			r.Header.Set("Origin", api.URL)
		}, 200},
		{"cookie from another page", "/api/chats", func(r *http.Request) {
			cookie(testToken)(r)
			r.Header.Set("Origin", "http://127.0.0.1:1")
		}, 401},
		{"session with token", config.SessionPath + "?" + config.TokenParam + "=" + testToken, nil, http.StatusSeeOther},
		{"session with wrong token", config.SessionPath + "?" + config.TokenParam + "=nope", nil, 401},
	}
	for _, c := range cases {
		if got := get(c.path, c.edit); got != c.want {
			t.Errorf("%s: status %d, want %d", c.name, got, c.want)
		}
	}
}

func TestSessionSetsCookie(t *testing.T) {
	api := tokenServer(t)
	res, err := (&http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}).
		Get(api.URL + config.SessionPath + "?" + config.TokenParam + "=" + testToken)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	var got *http.Cookie
	for _, c := range res.Cookies() {
		if c.Name == config.TokenCookie {
			got = c
		}
	}
	if got == nil || got.Value != testToken || !got.HttpOnly || got.SameSite != http.SameSiteStrictMode {
		t.Fatalf("cookie = %+v", got)
	}
	if loc := res.Header.Get("Location"); loc != "/" {
		t.Errorf("redirects to %q, want /", loc)
	}
}

func TestWithoutUpdates(t *testing.T) {
	api := tokenServer(t, server.WithoutUpdates())
	req, _ := http.NewRequest("POST", api.URL+"/api/update", nil)
	req.Header.Set("Authorization", "Bearer "+testToken)
	if got := status(t, req); got != http.StatusForbidden {
		t.Errorf("POST /api/update: status %d, want 403", got)
	}
}
