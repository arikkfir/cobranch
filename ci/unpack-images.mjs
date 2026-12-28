// Unpacks the images that job images kept, each an OCI image layout, into a directory of its own:
//
//   node ci/unpack-images.mjs <directory of layouts> <directory to unpack into>
//
// It runs as root, since kaniko lets root alone read the layers it writes.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [layoutsPath, imagesPath] = process.argv.slice(2);
for (const image of readdirSync(layoutsPath)) {
  const blobPath = (digest) => join(layoutsPath, image, "blobs", ...digest.split(":"));
  const read = (path) => JSON.parse(readFileSync(path, "utf8"));
  const { layers } = read(blobPath(read(join(layoutsPath, image, "index.json")).manifests[0].digest));
  mkdirSync(join(imagesPath, image));
  for (const { digest } of layers) execFileSync("tar", ["-xzf", blobPath(digest), "-C", join(imagesPath, image)], { stdio: "inherit" });
}
