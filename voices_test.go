package main

import (
	"strings"
	"testing"
)

func TestVoiceCatalog(t *testing.T) {
	catalog := parseSystemVoices(`Tingting (中文（中国大陆）) zh_CN # 你好
Tingting (中文（中国大陆）) zh_CN # 你好
Eddy (中文（中国大陆）)    zh_CN # 你好
Eddy (中文（台湾）)    zh_TW # 你好
Eddy (English)    en_US # Hello
Sinji            zh_HK # 你好
Sinji            zh_HK # 你好`)
	got := catalog.options
	if catalog.names["zh_TW:Eddy"] != "Eddy (中文（台湾）)" {
		t.Fatal("lost localized system name")
	}
	if len(got) != 4 || got[0].ID != "Tingting" || got[1].ID != "zh_CN:Eddy" || got[2].ID != "zh_TW:Eddy" || got[2].Group != "台湾华语" || got[3].Group != "粤语" {
		t.Fatalf("unexpected voices: %#v", got)
	}
}
func TestVoiceSelectionIsEngineSpecific(t *testing.T) {
	s := testService(t)
	s.voices.list = parseSystemVoices("Meijia zh_TW # 你好")
	for _, req := range []request{{Voice: "Vivian"}, {Voice: "Meijia", Model: "mlx"}, {Voice: "-f"}, {Voice: "?"}} {
		req.Text = "你好"
		if _, err := s.run(t.Context(), "narrate", req); err == nil || !strings.Contains(err.Error(), "音色") {
			t.Errorf("expected rejection of %q, got %v", req.Voice, err)
		}
	}
}
