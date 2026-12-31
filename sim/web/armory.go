package main

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const maxArmoryPageBytes = 2 << 20

var armoryHTTPClient = &http.Client{
	Timeout: 10 * time.Second,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 5 || req.URL.Scheme != "https" || req.URL.Host != "armory.warmane.com" {
			return errors.New("unexpected armory redirect")
		}
		return nil
	},
}

// The native app can fetch the public armory itself, without sending character
// names through the third-party CORS worker used by the static website.
func handleWarmaneArmory(w http.ResponseWriter, r *http.Request) {
	serveWarmaneArmory(w, r, armoryHTTPClient)
}

func serveWarmaneArmory(w http.ResponseWriter, r *http.Request, client *http.Client) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", http.MethodGet)
		http.Error(w, "Use GET for armory imports", http.StatusMethodNotAllowed)
		return
	}

	query := r.URL.Query()
	character, realm, page := strings.TrimSpace(query.Get("character")), query.Get("server"), query.Get("page")
	if page == "" {
		page = "profile"
	}
	if !validArmoryCharacter(character) || !validArmoryRealm(realm) || (page != "profile" && page != "talents" && page != "summary") {
		http.Error(w, "Invalid character, realm or armory page", http.StatusBadRequest)
		return
	}

	target := "https://armory.warmane.com/character/" + url.PathEscape(character) + "/" + url.PathEscape(realm) + "/" + page
	request, err := http.NewRequestWithContext(r.Context(), http.MethodGet, target, nil)
	if err != nil {
		http.Error(w, "Invalid armory request", http.StatusBadRequest)
		return
	}
	request.Header.Set("Accept", "text/html,application/xhtml+xml")
	request.Header.Set("User-Agent", "Mozilla/5.0 (compatible; wowsims-warmane-importer)")
	response, err := client.Do(request)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			http.Error(w, "Warmane did not answer in time", http.StatusGatewayTimeout)
		} else {
			http.Error(w, "Could not reach Warmane Armory", http.StatusBadGateway)
		}
		return
	}
	defer response.Body.Close()

	body, err := io.ReadAll(io.LimitReader(response.Body, maxArmoryPageBytes+1))
	if err != nil || len(body) > maxArmoryPageBytes {
		http.Error(w, "Could not read the Warmane armory page", http.StatusBadGateway)
		return
	}
	status := response.StatusCode
	if status == http.StatusTooManyRequests || (len(body) < 5000 && strings.Contains(strings.ToLower(string(body)), "too many requests")) {
		status = http.StatusTooManyRequests
	}
	if retryAfter := response.Header.Get("Retry-After"); retryAfter != "" {
		w.Header().Set("Retry-After", retryAfter)
	}
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

func validArmoryCharacter(character string) bool {
	if length := utf8.RuneCountInString(character); length < 2 || length > 12 {
		return false
	}
	for _, char := range character {
		if !unicode.IsLetter(char) {
			return false
		}
	}
	return true
}

func validArmoryRealm(realm string) bool {
	switch realm {
	case "Onyxia", "Icecrown", "Lordaeron", "Blackrock":
		return true
	default:
		return false
	}
}
