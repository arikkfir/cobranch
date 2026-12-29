package rest

import (
	"net/http"
	"testing"
	"time"

	contract "cobranch.dev/api"
)

// TestSunsets tests that the contract gives each deprecated operation the date that its answers' Sunset header says, as
// x-sunset: before that date, the check of the contract refuses to have the operation removed (ci/api-contract.sh).
func TestSunsets(t *testing.T) {
	t.Parallel()
	headers := map[string]string{"listBuiltInRoles": rolesSunset, "removeModel": catalogSunset, "getDeletedBranch": deletedBranchSunset}
	spec, err := contract.REST()
	if err != nil {
		t.Fatal(err)
	}
	for path, item := range spec.Paths.Map() {
		for method, op := range item.Operations() {
			if !op.Deprecated {
				continue
			}
			t.Run(op.OperationID, func(t *testing.T) {
				t.Parallel()
				at, err := http.ParseTime(headers[op.OperationID])
				if err != nil {
					t.Fatalf("%s %s is deprecated, and this test knows no Sunset header of it: %v", method, path, err)
				}
				if got, want := op.Extensions["x-sunset"], at.Format(time.DateOnly); got != want {
					t.Errorf("x-sunset is %v, and the answers' Sunset header says %s", got, want)
				}
			})
		}
	}
}
