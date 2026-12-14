//go:build darwin && cgo

package main

/*
#cgo LDFLAGS: -framework Foundation -framework CFNetwork
#include <stdlib.h>
char *omniProxy(const char *target);
*/
import "C"

import (
	"net/url"
	"unsafe"
)

func systemProxy(target *url.URL) (*url.URL, bool) {
	raw := C.CString(target.String())
	defer C.free(unsafe.Pointer(raw))
	result := C.omniProxy(raw)
	if result == nil {
		return nil, false
	}
	defer C.free(unsafe.Pointer(result))
	if *result == 0 {
		return nil, true
	}
	p, err := url.Parse(C.GoString(result))
	if err != nil || p.Hostname() == "" {
		return nil, false
	}
	return p, true
}
