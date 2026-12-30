package main

import "testing"

func TestStylesheetTextStyles(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name, textStyles string
		want             []string
		wantErr          string
	}{
		{name: "Inter is the sans font, whatever the style's name",
			textStyles: `{"name": "Mono/Label", "family": "Inter", "style": "Medium", "size": 13, "lineHeight": 18, "letterSpacing": "0%"}`,
			want:       []string{"--text-mono-label: 500 13px/18px var(--font-sans);", "--text-mono-label-tracking: 0%;"}},
		{name: "JetBrains Mono is the mono font, whatever the style's name",
			textStyles: `{"name": "Body/Small Strong", "family": "JetBrains Mono", "style": "Bold", "size": 13, "lineHeight": "auto", "letterSpacing": -0.2}`,
			want:       []string{"--text-body-small-strong: 700 13px/normal var(--font-mono);", "--text-body-small-strong-tracking: -0.2px;"}},
		{name: "a typeface the Console doesn't serve is refused",
			textStyles: `{"name": "Body", "family": "Roboto", "style": "Regular", "size": 13, "lineHeight": 18, "letterSpacing": 0}`,
			wantErr:    "text style Body is in Roboto, a typeface the Console doesn't serve"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			checkSection(t, exportOf(t, "Tokens", "", tt.textStyles, ""), "Text styles", tt.want, tt.wantErr)
		})
	}
}

func TestStylesheetEffectStyles(t *testing.T) {
	t.Parallel()
	const ring = `{"name": "ring", "css": "--ring", "type": "COLOR", "values": {"Value": "#3b82f6"}}`
	tests := []struct {
		name, effectStyles string
		want               []string
		wantErr            string
	}{
		{name: "a background blur is half Figma's radius, and no shadow",
			effectStyles: `{"name": "Glass", "effects": [{"type": "BACKGROUND_BLUR", "radius": 36}]}`,
			want:         []string{"--blur-glass: blur(18px);"}},
		{name: "shadows follow their variables, the last one first, since Figma paints it on top as CSS does the first",
			effectStyles: `{"name": "Focus/Ring", "effects": [
				{"type": "DROP_SHADOW", "x": 0, "y": 1, "radius": 2, "spread": 3, "color": {"alias": "--ring"}},
				{"type": "INNER_SHADOW", "x": 0, "y": 0, "radius": 4, "spread": 0, "color": "#0b0d0f80"}]}`,
			want: []string{"--shadow-focus-ring: inset 0px 0px 4px 0px #0b0d0f80, 0px 1px 2px 3px var(--ring);"}},
		{name: "a shadow and a blur are a token each",
			effectStyles: `{"name": "Glass", "effects": [{"type": "BACKGROUND_BLUR", "radius": 36},
				{"type": "DROP_SHADOW", "x": 0, "y": 1, "radius": 2, "spread": 0, "color": {"alias": "--ring"}}]}`,
			want: []string{"--shadow-glass: 0px 1px 2px 0px var(--ring);", "--blur-glass: blur(18px);"}},
		{name: "a progressive blur is refused",
			effectStyles: `{"name": "Glass", "effects": [{"type": "BACKGROUND_BLUR", "radius": 36, "blurType": "PROGRESSIVE"}]}`,
			wantErr:      "effect style Glass: its background blur is PROGRESSIVE, which has no CSS value"},
		{name: "a layer blur is refused",
			effectStyles: `{"name": "Soft", "effects": [{"type": "LAYER_BLUR", "radius": 36}]}`,
			wantErr:      "effect style Soft: a LAYER_BLUR is an effect tokens.css doesn't carry"},
		{name: "a style with no visible effect is refused",
			effectStyles: `{"name": "Empty", "effects": []}`,
			wantErr:      "effect style Empty has no visible effect"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			checkSection(t, exportOf(t, "Tokens", ring, "", tt.effectStyles), "Effect styles", tt.want, tt.wantErr)
		})
	}
}
