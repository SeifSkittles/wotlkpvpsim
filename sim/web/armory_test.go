package main

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type armoryRoundTripper func(*http.Request) (*http.Response, error)

func (fn armoryRoundTripper) RoundTrip(request *http.Request) (*http.Response, error) {
	return fn(request)
}

type trackedArmoryBody struct {
	io.Reader
	closed bool
}

func (body *trackedArmoryBody) Close() error {
	body.closed = true
	return nil
}

func TestWarmaneArmoryProxy(t *testing.T) {
	body := &trackedArmoryBody{Reader: strings.NewReader("<html>public armory profile</html>")}
	client := &http.Client{Transport: armoryRoundTripper(func(request *http.Request) (*http.Response, error) {
		if request.URL.String() != "https://armory.warmane.com/character/Example/Onyxia/profile" {
			t.Fatalf("Unexpected upstream: %s", request.URL)
		}
		return &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: body}, nil
	})}
	recorder := httptest.NewRecorder()
	serveWarmaneArmory(recorder, httptest.NewRequest(http.MethodGet, "/warmaneArmory?character=Example&server=Onyxia&page=profile", nil), client)
	if recorder.Code != http.StatusOK || recorder.Body.String() != "<html>public armory profile</html>" {
		t.Fatalf("Unexpected proxy result: %d %s", recorder.Code, recorder.Body)
	}
	if !body.closed {
		t.Fatal("Upstream response body was not closed")
	}
	if recorder.Header().Get("Content-Type") != "text/plain; charset=utf-8" || recorder.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatal("Imported HTML must not execute as a local page")
	}
}

func TestWarmaneArmoryRejectsInvalidRequests(t *testing.T) {
	client := &http.Client{Transport: armoryRoundTripper(func(request *http.Request) (*http.Response, error) {
		t.Fatal("Invalid request reached upstream")
		return nil, nil
	})}
	for _, test := range []struct {
		method, query string
		status        int
	}{
		{http.MethodPost, "?character=Example&server=Onyxia", http.StatusMethodNotAllowed},
		{http.MethodGet, "?character=..&server=Onyxia", http.StatusBadRequest},
		{http.MethodGet, "?character=Example&server=evil.example", http.StatusBadRequest},
		{http.MethodGet, "?character=Example&server=Onyxia&page=../../", http.StatusBadRequest},
		{http.MethodGet, "?character=Example&server=Onyxia&page=private", http.StatusBadRequest},
	} {
		t.Run(test.query+test.method, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			serveWarmaneArmory(recorder, httptest.NewRequest(test.method, "/warmaneArmory"+test.query, nil), client)
			if recorder.Code != test.status {
				t.Fatalf("Got status %d, want %d", recorder.Code, test.status)
			}
		})
	}
}

func TestWarmaneArmoryRateLimitsAndFailures(t *testing.T) {
	for _, test := range []struct {
		name, body         string
		upstream, expected int
		failure            error
	}{
		{"soft rate limit", "Too many requests", http.StatusOK, http.StatusTooManyRequests, nil},
		{"rate limit", "Retry later", http.StatusTooManyRequests, http.StatusTooManyRequests, nil},
		{"not found", "Not found", http.StatusNotFound, http.StatusNotFound, nil},
		{"timeout", "", 0, http.StatusGatewayTimeout, context.DeadlineExceeded},
		{"oversized page", strings.Repeat("x", maxArmoryPageBytes+1), http.StatusOK, http.StatusBadGateway, nil},
	} {
		t.Run(test.name, func(t *testing.T) {
			client := &http.Client{Transport: armoryRoundTripper(func(request *http.Request) (*http.Response, error) {
				if test.failure != nil {
					return nil, test.failure
				}
				return &http.Response{StatusCode: test.upstream, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(test.body))}, nil
			})}
			recorder := httptest.NewRecorder()
			serveWarmaneArmory(recorder, httptest.NewRequest(http.MethodGet, "/warmaneArmory?character=Example&server=Onyxia", nil), client)
			if recorder.Code != test.expected {
				t.Fatalf("Got %d, want %d", recorder.Code, test.expected)
			}
		})
	}
}

func TestWarmaneArmoryRedirectsStayOnArmory(t *testing.T) {
	for _, target := range []string{"https://example.com/", "http://armory.warmane.com/", "https://armory.warmane.com.evil.example/"} {
		request := httptest.NewRequest(http.MethodGet, target, nil)
		if armoryHTTPClient.CheckRedirect(request, nil) == nil {
			t.Fatalf("Allowed redirect to %s", target)
		}
	}
	if !validArmoryCharacter("Éxample") || validArmoryCharacter("Example/name") {
		t.Fatal("Invalid character name validation")
	}
}
