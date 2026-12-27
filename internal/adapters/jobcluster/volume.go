package jobcluster

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	corev1 "k8s.io/api/core/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"

	"cobranch.dev/internal/services/runner"
	"cobranch.dev/internal/services/taskrunner"
)

// labelVolume names the volume a claim is, by its ID (taskrunner.Launch.VolumeID), which no pod's name or label holds.
const labelVolume = "cobranch.dev/volume"

// The directories of a volume, each mounted at a place of its own in the pod: a new disk's root may hold a file
// system's own lost+found, and Git clones only into an empty directory.
const (
	volumeWorkspaceDir = "workspace"
	volumeHomeDir      = "home"
)

// volumeClaimName is the name of the claim of the volume id.
func volumeClaimName(id uuid.UUID) string { return "volume-" + id.String() }

// claimSpec asks for a volume of size bytes, of the StorageClass class or the cluster's default when empty, mounted as
// mode says.
func claimSpec(class string, size int64, mode corev1.PersistentVolumeAccessMode) corev1.PersistentVolumeClaimSpec {
	spec := corev1.PersistentVolumeClaimSpec{AccessModes: []corev1.PersistentVolumeAccessMode{mode},
		Resources: corev1.VolumeResourceRequirements{Requests: corev1.ResourceList{corev1.ResourceStorage: *resource.NewQuantity(size, resource.BinarySI)}}}
	if class != "" {
		spec.StorageClassName = &class
	}
	return spec
}

// createVolume creates the claim of the volume l's pod mounts, unless an earlier pod's start did, for one pod at a time:
// the cluster starts none on it while another is there. It looks for the claim first, since a full quota refuses to
// create one that is there already as it refuses a new one.
func (c *Cluster) createVolume(ctx context.Context, l taskrunner.Launch) error {
	ns, name := c.namespace(l.Task.OrgID), volumeClaimName(l.VolumeID)
	claims := c.client.CoreV1().PersistentVolumeClaims(ns)
	_, err := claims.Get(ctx, name, metav1.GetOptions{})
	if err == nil {
		return nil
	}
	if !apierrors.IsNotFound(err) {
		return fmt.Errorf("reading volume claim %s in namespace %s: %w", name, ns, err)
	}
	claim := &corev1.PersistentVolumeClaim{
		ObjectMeta: metav1.ObjectMeta{Name: name, Namespace: ns, Labels: map[string]string{labelVolume: l.VolumeID.String()}},
		Spec:       claimSpec(c.cfg.AgentStorageClass, c.cfg.AgentVolumeSize, corev1.ReadWriteOncePod)}
	describe(&claim.ObjectMeta, "task", l.Task.OrgID, volumeSubject(l.Task))
	_, err = claims.Create(ctx, claim, metav1.CreateOptions{FieldManager: fieldManager})
	if apierrors.IsNotFound(err) {
		c.forget(l.Task.OrgID)
		return fmt.Errorf("creating volume claim %s in namespace %s, which isn't there: %w", name, ns, err)
	}
	if err != nil {
		return classify(err, "creating volume claim "+name)
	}
	return nil
}

// volumeSubject is what the volume of t's pods is for: t's drive, whose other tasks mount it too, or t itself.
func volumeSubject(t taskrunner.Task) runner.Subject {
	subject := runner.Subject{OrgSlug: t.OrgSlug, AgentID: t.AgentID, DriveID: t.DriveID}
	if t.DriveID == uuid.Nil {
		subject.TaskNumber = t.Number
	}
	return subject
}

// Volumes lists the organization's volumes, by ID (taskrunner.Cluster).
func (c *Cluster) Volumes(ctx context.Context, orgID uuid.UUID) (_ []uuid.UUID, err error) {
	ctx, span := tracer.Start(ctx, "jobcluster.Cluster.Volumes", orgAttr(orgID))
	defer span.End()
	defer func() { record(span, err) }()
	list, err := c.client.CoreV1().PersistentVolumeClaims(c.namespace(orgID)).List(ctx, metav1.ListOptions{LabelSelector: labelVolume})
	if err != nil {
		return nil, fmt.Errorf("listing the volume claims in namespace %s: %w", c.namespace(orgID), err)
	}
	var out []uuid.UUID
	for _, claim := range list.Items {
		if id, err := uuid.Parse(claim.Labels[labelVolume]); err == nil {
			out = append(out, id)
		}
	}
	return out, nil
}

// RemoveVolume deletes the volume's claim, which the cluster keeps until no pod mounts it (taskrunner.Cluster).
func (c *Cluster) RemoveVolume(ctx context.Context, orgID, volumeID uuid.UUID) (err error) {
	ctx, span := tracer.Start(ctx, "jobcluster.Cluster.RemoveVolume", orgAttr(orgID))
	defer span.End()
	defer func() { record(span, err) }()
	name := volumeClaimName(volumeID)
	err = c.client.CoreV1().PersistentVolumeClaims(c.namespace(orgID)).Delete(ctx, name, metav1.DeleteOptions{})
	if err != nil && !apierrors.IsNotFound(err) {
		return fmt.Errorf("deleting volume claim %s: %w", name, err)
	}
	return nil
}
