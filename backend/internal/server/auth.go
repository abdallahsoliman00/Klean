package server

import (
	"crypto/subtle"
	"net/http"
	"strings"

	"klean/backend/internal/config"
)

// requireToken lets a request through only when it carries token: as
// "Authorization: Bearer <token>", or in the cookie the window gets from
// config.SessionPath. A cookie is only taken from Klean's own pages, so
// another page on this machine can't use it. /api/health stays open, so
// the desktop app and a second copy can tell the server is up.
func requireToken(next http.Handler, token string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/health":
		case r.URL.Path == config.SessionPath:
			startSession(w, r, token)
			return
		case !authorized(r, token):
			if strings.HasPrefix(r.URL.Path, "/api/") {
				fail(w, http.StatusUnauthorized, "This Klean server needs its token.")
			} else {
				http.Error(w, "Open Klean from its app.", http.StatusUnauthorized)
			}
			return
		}
		next.ServeHTTP(w, r)
	})
}

// startSession keeps a correct token in a cookie and goes on to the UI.
func startSession(w http.ResponseWriter, r *http.Request, token string) {
	if !sameToken(r.URL.Query().Get(config.TokenParam), token) {
		http.Error(w, "Wrong token.", http.StatusUnauthorized)
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     config.TokenCookie,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
	})
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

// authorized reports whether r carries the token in a way that is accepted.
func authorized(r *http.Request, token string) bool {
	if bearer, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer "); ok {
		return sameToken(bearer, token)
	}
	c, err := r.Cookie(config.TokenCookie)
	return err == nil && sameToken(c.Value, token) && sameOrigin(r)
}

// sameOrigin reports whether r comes from a page served here (or names no
// page at all, as a same-origin GET and an image may not). Browsers send a
// cookie to every port of a host, so another server's page would have it too.
func sameOrigin(r *http.Request) bool {
	origin := r.Header.Get("Origin")
	return origin == "" || origin == "http://"+r.Host
}

func sameToken(got, want string) bool {
	return subtle.ConstantTimeCompare([]byte(got), []byte(want)) == 1
}
