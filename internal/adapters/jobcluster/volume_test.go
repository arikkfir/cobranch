package jobcluster

import (
	"context"
	"errors"
	"reflect"
	"slices"
	"testing"

	"github.com/google/uuid"
	corev1 "k8s.io/api/core/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/kubernetes/fake"
	k8stesting "k8s.io/client-go/testing"

	"cobranch.dev/internal/services/runner"
)

// claims are the volume claims client's cluster holds.
func claims(t *testing.T, client *fake.Clientset) []corev1.PersistentVolumeClaim {
	t.Helper()
	list, err := client.CoreV1().PersistentVolumeClaims(ns).List(context.Background(), metav1.ListOptions{})
	if err != nil {
		t.Fatal(err)
	}
	return list.Items
}

func TestStartTaskVolume(t *testing.T) {
	for _, tt := range []struct {
		name, class string
		wantClass   *string
	}{
		{name: "of the installation's StorageClass", class: "fast", wantClass: new("fast")},
		{name: "of the cluster's default StorageClass"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			ctx := context.Background()
			client := fake.NewClientset()
			cfg := taskConfig()
			cfg.AgentStorageClass = tt.class
			c := New(client, cfg)
			for pod := range 2 {
				if err := c.StartTask(ctx, taskLaunch(pod+1)); err != nil {
					t.Fatalf("StartTask() of pod %d = %v", pod+1, err)
				}
			}
			made := claims(t, client)
			if len(made) != 1 {
				t.Fatalf("claims = %+v, want the one both pods mount", made)
			}
			claim := made[0]
			if claim.Labels[labelVolume] != taskID.String() || len(claim.OwnerReferences) != 0 || claim.Spec.Resources.Requests.Storage().String() != "10Gi" ||
				!slices.Equal(claim.Spec.AccessModes, []corev1.PersistentVolumeAccessMode{corev1.ReadWriteOncePod}) ||
				(claim.Spec.StorageClassName == nil) != (tt.wantClass == nil) || (tt.wantClass != nil && *claim.Spec.StorageClassName != *tt.wantClass) {
				t.Errorf("claim = %+v", claim)
			}
			for pod := range 2 {
				checkVolumeMounted(t, client, taskPodName(taskID, pod+1), claim.Name)
			}
		})
	}
}

// TestVolumeSaysWhatItIsFor checks the claims' labels that say whose work a volume holds: a drive's names no task, since
// the drive's other tasks mount it too.
func TestVolumeSaysWhatItIsFor(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name                  string
		drive                 uuid.UUID
		wantDrive, wantNumber string
	}{
		{name: "a task's", wantNumber: "3"},
		{name: "a drive's", drive: driveID, wantDrive: driveID.String()},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			client := fake.NewClientset()
			l := taskLaunch(1)
			l.Task.AgentID, l.Task.Number, l.Task.DriveID = agentID, 3, tt.drive
			if err := New(client, taskConfig()).StartTask(t.Context(), l); err != nil {
				t.Fatalf("StartTask() = %v", err)
			}
			made := claims(t, client)
			if len(made) != 1 {
				t.Fatalf("claims = %+v, want one", made)
			}
			if got := made[0].Labels; got[labelDrive] != tt.wantDrive || got[labelTaskNumber] != tt.wantNumber || got[labelAgent] != agentID.String() {
				t.Errorf("labels = %v, want drive %q, task number %q and agent %s", got, tt.wantDrive, tt.wantNumber, agentID)
			}
		})
	}
}

// checkVolumeMounted checks that the pod's harness, and no other container of it, has its workspace and its home on the
// claim's volume, each in a directory of its own, and that mounting it changes no file's rights a second time.
func checkVolumeMounted(t *testing.T, client *fake.Clientset, pod, claim string) {
	t.Helper()
	p, err := client.CoreV1().Pods(ns).Get(context.Background(), pod, metav1.GetOptions{})
	if err != nil {
		t.Fatal(err)
	}
	i := slices.IndexFunc(p.Spec.Volumes, func(v corev1.Volume) bool {
		return v.PersistentVolumeClaim != nil && v.PersistentVolumeClaim.ClaimName == claim
	})
	if i < 0 {
		t.Fatalf("pod %s's volumes = %+v, want claim %s", pod, p.Spec.Volumes, claim)
	}
	mounts := func(containers []corev1.Container) []corev1.VolumeMount {
		var out []corev1.VolumeMount
		for _, c := range containers {
			for _, m := range c.VolumeMounts {
				if m.Name == p.Spec.Volumes[i].Name {
					out = append(out, m)
				}
			}
		}
		return out
	}
	want := []corev1.VolumeMount{{Name: volumeFiles, MountPath: "/workspace", SubPath: "workspace"}, {Name: volumeFiles, MountPath: "/home/agent", SubPath: "home"}}
	if got := mounts(p.Spec.Containers); !reflect.DeepEqual(got, want) || len(mounts(p.Spec.InitContainers)) != 0 {
		t.Errorf("pod %s mounts it at %+v and %+v, want %+v in the harness alone", pod, got, mounts(p.Spec.InitContainers), want)
	}
	if policy := p.Spec.SecurityContext.FSGroupChangePolicy; policy == nil || *policy != corev1.FSGroupChangeOnRootMismatch {
		t.Errorf("pod %s's fsGroupChangePolicy = %v, want OnRootMismatch", pod, policy)
	}
}

func TestStartTaskVolumeRefusals(t *testing.T) {
	claims := schema.GroupResource{Resource: "persistentvolumeclaims"}
	quota := apierrors.NewForbidden(claims, "volume", errors.New("exceeded quota: cobranch-quota, requested: requests.storage=10Gi"))
	there := &corev1.PersistentVolumeClaim{ObjectMeta: metav1.ObjectMeta{Name: volumeClaimName(taskID), Namespace: ns}}
	tests := []struct {
		name     string
		existing []runtime.Object
		verb     string
		refusal  error
		want     error
		wantPods int
	}{
		{name: "no room in the quota", verb: "create", refusal: quota, want: runner.ErrNoRoom},
		{name: "no room in the quota that the volume itself fills", existing: []runtime.Object{there}, verb: "create", refusal: quota, wantPods: 1},
		{name: "a namespace that isn't there", verb: "create", refusal: apierrors.NewNotFound(schema.GroupResource{Resource: "namespaces"}, ns),
			want: apierrors.NewNotFound(schema.GroupResource{Resource: "namespaces"}, ns)},
		{name: "a claim that can't be read", existing: []runtime.Object{there}, verb: "get", refusal: apierrors.NewForbidden(claims, "volume", nil),
			want: apierrors.NewForbidden(claims, "volume", nil)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			client := fake.NewClientset(tt.existing...)
			client.PrependReactor(tt.verb, "persistentvolumeclaims", func(k8stesting.Action) (bool, runtime.Object, error) { return true, nil, tt.refusal })
			err := New(client, taskConfig()).StartTask(context.Background(), taskLaunch(1))
			if (err == nil) != (tt.want == nil) || (errors.Is(tt.want, runner.ErrNoRoom) && !errors.Is(err, runner.ErrNoRoom)) ||
				apierrors.ReasonForError(errors.Unwrap(err)) != apierrors.ReasonForError(tt.want) {
				t.Errorf("StartTask() = %v, want %v", err, tt.want)
			}
			pods, _ := client.CoreV1().Pods(ns).List(context.Background(), metav1.ListOptions{})
			if len(pods.Items) != tt.wantPods {
				t.Errorf("started %d pods, want %d", len(pods.Items), tt.wantPods)
			}
		})
	}
}

func TestVolumes(t *testing.T) {
	ctx := context.Background()
	claim := func(name, id string) *corev1.PersistentVolumeClaim {
		c := &corev1.PersistentVolumeClaim{ObjectMeta: metav1.ObjectMeta{Name: name, Namespace: ns}}
		if id != "" {
			c.Labels = map[string]string{labelVolume: id}
		}
		return c
	}
	client := fake.NewClientset(claim(volumeClaimName(taskID), taskID.String()), claim(volumeClaimName(otherTask), otherTask.String()),
		claim("run-cobranch-artifact-0", ""), claim("stray", "not-an-id"))
	c := New(client, taskConfig())
	ids, err := c.Volumes(ctx, org)
	slices.SortFunc(ids, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	if err != nil || !slices.Equal(ids, []uuid.UUID{otherTask, taskID}) {
		t.Errorf("Volumes() = %v, %v, want the two tasks'", ids, err)
	}
	for range 2 { // the second finds it gone
		if err := c.RemoveVolume(ctx, org, taskID); err != nil {
			t.Fatalf("RemoveVolume() = %v", err)
		}
	}
	if left := claims(t, client); len(left) != 3 || slices.ContainsFunc(left, func(c corev1.PersistentVolumeClaim) bool { return c.Labels[labelVolume] == taskID.String() }) {
		t.Errorf("left %+v, want all but the task's", left)
	}
}
