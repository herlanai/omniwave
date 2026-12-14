//go:build !darwin || !cgo

package main

import "net/url"

func systemProxy(*url.URL) (*url.URL, bool) { return nil, false }
