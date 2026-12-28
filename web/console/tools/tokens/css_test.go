package main

import (
	"cmp"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

// exportOf is an export as figma-export.js writes it, with one collection of one mode, Value, and the styles, each
// argument the JSON of a list's items.
func exportOf(t *testing.T, collectionName, variables, textStyles, effectStyles string) export {
	t.Helper()
	data := fmt.Sprintf(`{"file": "file", "collections": [{"name": %q, "modes": ["Value"], "variables": [%s]}],
		"textStyles": [%s], "effectStyles": [%s]}`, collectionName, variables, textStyles, effectStyles)
	var e export
	if err := json.Unmarshal([]byte(data), &e); err != nil {
		t.Fatalf("parsing the export %s: %v", data, err)
	}
	return e
}

// checkSection fails the test unless the export's stylesheet has exactly the declarations want under the comment
// title, or, with a wantErr, unless the export is refused with it.
func checkSection(t *testing.T, e export, title string, want []string, wantErr string) {
	t.Helper()
	css, err := stylesheet(e)
	if wantErr != "" {
		if err == nil || err.Error() != wantErr {
			t.Fatalf("stylesheet() = %v, want %q", err, wantErr)
		}
		return
	}
	if err != nil {
		t.Fatalf("stylesheet() = %v", err)
	}
	_, section, found := strings.Cut(css, "\n  /* "+title+" */\n")
	if !found {
		t.Fatalf("stylesheet() has no section %q:\n%s", title, css)
	}
	// A section ends at the blank line before the next one, or with the rule.
	section, _, _ = strings.Cut(section, "}")
	section, _, _ = strings.Cut(section, "\n\n")
	got := strings.TrimSuffix(section, "\n")
	if wantSection := "  " + strings.Join(want, "\n  "); got != wantSection {
		t.Errorf("section %q is\n%s\nwant\n%s", title, got, wantSection)
	}
}

// variableTest is an export's variables, in collection Tokens unless it names another, and what they are in CSS.
type variableTest struct {
	name, collectionName, variables string
	want                            []string
	wantErr                         string
}

// testVariables runs each of the tests side by side.
func testVariables(t *testing.T, tests []variableTest) {
	t.Helper()
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			collectionName := cmp.Or(tt.collectionName, "Tokens")
			checkSection(t, exportOf(t, collectionName, tt.variables, "", ""), collectionName, tt.want, tt.wantErr)
		})
	}
}

func TestStylesheetColors(t *testing.T) {
	t.Parallel()
	testVariables(t, []variableTest{
		{name: "a six-digit colour is itself",
			variables: `{"name": "gray", "css": "--gray", "type": "COLOR", "values": {"Value": "#f8f9fa"}}`,
			want:      []string{"--gray: #f8f9fa;"}},
		{name: "an eight-digit colour keeps its opacity",
			variables: `{"name": "scrim", "css": "--scrim", "type": "COLOR", "values": {"Value": "#0b0d0f80"}}`,
			want:      []string{"--scrim: #0b0d0f80;"}},
		{name: "a colour composed of another and an opacity is refused",
			variables: `{"name": "tint", "css": "--tint", "type": "COLOR", "values": {"Value": {"color": "#f8f9fa", "opacity": 42}}}`,
			wantErr:   `variable tint in mode Value: colour {"color": "#f8f9fa", "opacity": 42} isn't a hex colour`},
		{name: "a colour whose digits aren't numbers is refused",
			variables: `{"name": "tint", "css": "--tint", "type": "COLOR", "values": {"Value": "#NaNNaNNaN"}}`,
			wantErr:   `variable tint in mode Value: colour "#NaNNaNNaN" isn't a hex colour`},
	})
}

func TestStylesheetNumbers(t *testing.T) {
	t.Parallel()
	testVariables(t, []variableTest{
		{name: "a number is a length",
			variables: `{"name": "space", "css": "--space", "type": "FLOAT", "scopes": ["GAP"], "values": {"Value": 16}}`,
			want:      []string{"--space: 16px;"}},
		{name: "a number without scopes is a length",
			variables: `{"name": "space", "css": "--space", "type": "FLOAT", "values": {"Value": 1.5}}`,
			want:      []string{"--space: 1.5px;"}},
		{name: "a layer's opacity is a ratio",
			variables: `{"name": "faded", "css": "--faded", "type": "FLOAT", "scopes": ["OPACITY"], "values": {"Value": 42}}`,
			want:      []string{"--faded: 0.42;"}},
		{name: "a colour's opacity is a ratio",
			variables: `{"name": "faded", "css": "--faded", "type": "FLOAT", "scopes": ["COLOR_OPACITY"], "values": {"Value": 42}}`,
			want:      []string{"--faded: 0.42;"}},
		{name: "both opacities ask for one unit",
			variables: `{"name": "faded", "css": "--faded", "type": "FLOAT", "scopes": ["OPACITY", "COLOR_OPACITY"], "values": {"Value": 42}}`,
			want:      []string{"--faded: 0.42;"}},
		{name: "a font weight has no unit",
			variables: `{"name": "strong", "css": "--strong", "type": "FLOAT", "scopes": ["FONT_WEIGHT"], "values": {"Value": 500}}`,
			want:      []string{"--strong: 500;"}},
		{name: "a number of collection Number has no unit, in the digits that name it", collectionName: "Number",
			variables: `{"name": "leading", "css": "--leading", "type": "FLOAT", "scopes": ["LINE_HEIGHT"], "values": {"Value": 1.2000000476837158}}`,
			want:      []string{"--leading: 1.2;"}},
		{name: "an opacity of collection Number is a ratio", collectionName: "Number",
			variables: `{"name": "faded", "css": "--faded", "type": "FLOAT", "scopes": ["OPACITY"], "values": {"Value": 42}}`,
			want:      []string{"--faded: 0.42;"}},
		{name: "scopes that ask for two units are refused",
			variables: `{"name": "mixed", "css": "--mixed", "type": "FLOAT", "scopes": ["WIDTH_HEIGHT", "OPACITY"], "values": {"Value": 42}}`,
			wantErr:   "variable mixed: its scopes WIDTH_HEIGHT, OPACITY ask for both kinds LENGTH and OPACITY"},
		{name: "a timing is in seconds",
			variables: `{"name": "fast", "css": "--fast", "type": "TIMING", "values": {"Value": 0.15}}`,
			want:      []string{"--fast: 0.15s;"}},
	})
}

func TestStylesheetVariables(t *testing.T) {
	t.Parallel()
	testVariables(t, []variableTest{
		{name: "an alias is the variable it names, even one after it",
			variables: `{"name": "faded", "css": "--faded", "type": "FLOAT", "scopes": ["OPACITY"], "values": {"Value": {"alias": "--n-42"}}},
				{"name": "n/42", "css": "--n-42", "type": "FLOAT", "scopes": ["OPACITY"], "values": {"Value": 42}}`,
			want: []string{"--faded: var(--n-42);", "--n-42: 0.42;"}},
		{name: "an alias of a number in another unit is refused",
			variables: `{"name": "n/42", "css": "--n-42", "type": "FLOAT", "values": {"Value": 42}},
				{"name": "faded", "css": "--faded", "type": "FLOAT", "scopes": ["OPACITY"], "values": {"Value": {"alias": "--n-42"}}}`,
			wantErr: `variable faded in mode Value: its kind is OPACITY, but it names --n-42, whose kind is "LENGTH"`},
		{name: "an alias of no variable is refused",
			variables: `{"name": "faded", "css": "--faded", "type": "FLOAT", "values": {"Value": {"alias": "--gone"}}}`,
			wantErr:   `variable faded in mode Value: its kind is LENGTH, but it names --gone, whose kind is ""`},
		{name: "two variables with one CSS name are refused",
			variables: `{"name": "gray/50", "css": "--gray", "type": "COLOR", "values": {"Value": "#f8f9fa"}},
				{"name": "gray/100", "css": "--gray", "type": "COLOR", "values": {"Value": "#f1f3f5"}}`,
			wantErr: `variable gray/100 has CSS name "--gray" in codeSyntax, as another variable does`},
		{name: "a text is refused",
			variables: `{"name": "label", "css": "--label", "type": "STRING", "values": {"Value": "Cobranch"}}`,
			wantErr:   "variable label in mode Value: type STRING has no CSS value"},
	})
}

func TestStylesheetEasings(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name, easing, want string
		refused            bool
	}{
		{name: "linear", easing: `{"type": "LINEAR"}`, want: "linear"},
		{name: "ease in", easing: `{"type": "EASE_IN"}`, want: "ease-in"},
		{name: "ease out", easing: `{"type": "EASE_OUT"}`, want: "ease-out"},
		{name: "ease in and out", easing: `{"type": "EASE_IN_AND_OUT"}`, want: "ease-in-out"},
		{name: "a custom curve is its four numbers",
			easing: `{"type": "CUSTOM_CUBIC_BEZIER", "easingFunctionCubicBezier": {"x1": 0.20000000298023224, "y1": 0, "x2": 0, "y2": 1.5}}`,
			want:   "cubic-bezier(0.2, 0, 0, 1.5)"},
		{name: "a custom curve without its numbers is refused", easing: `{"type": "CUSTOM_CUBIC_BEZIER"}`, refused: true},
		{name: "a custom spring is refused",
			easing: `{"type": "CUSTOM_SPRING", "easingFunctionSpring": {"mass": 1, "stiffness": 100, "damping": 15}}`, refused: true},
		{name: "preset gentle is refused", easing: `{"type": "GENTLE"}`, refused: true},
		{name: "preset quick is refused", easing: `{"type": "QUICK"}`, refused: true},
		{name: "preset bouncy is refused", easing: `{"type": "BOUNCY"}`, refused: true},
		{name: "preset slow is refused", easing: `{"type": "SLOW"}`, refused: true},
		{name: "preset hold is refused", easing: `{"type": "HOLD"}`, refused: true},
		{name: "ease in back is refused", easing: `{"type": "EASE_IN_BACK"}`, refused: true},
		{name: "ease out back is refused", easing: `{"type": "EASE_OUT_BACK"}`, refused: true},
		{name: "ease in and out back is refused", easing: `{"type": "EASE_IN_AND_OUT_BACK"}`, refused: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			wantErr := ""
			if tt.refused {
				wantErr = "variable curve in mode Value: easing " + tt.easing +
					" is neither a custom curve nor one CSS names: draw it as a custom curve"
			}
			variables := `{"name": "curve", "css": "--curve", "type": "EASING", "values": {"Value": ` + tt.easing + `}}`
			checkSection(t, exportOf(t, "Tokens", variables, "", ""), "Tokens", []string{"--curve: " + tt.want + ";"}, wantErr)
		})
	}
}
