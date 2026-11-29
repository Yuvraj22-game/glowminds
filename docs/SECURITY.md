# Security response: Dialogflow service-account key

If a Dialogflow service-account key has been exposed, treat it as compromised even
if the key file is no longer present in the working tree.

## Rotate the key

1. In Google Cloud Console, open **IAM & Admin → Service Accounts** for the
   affected project and identify the service account used by Dialogflow.
2. Create a replacement key, store it in an approved secrets manager, and update
   the deployment to provide either `GOOGLE_APPLICATION_CREDENTIALS` (a mounted
   secret file path) or `GOOGLE_CREDENTIALS_JSON` (base64-encoded JSON).
3. Deploy the replacement and verify `GET /ready` returns `200` and a real chat
   request succeeds.
4. Disable and delete every old key for that service account. Review Cloud Audit
   Logs for unexpected use and remove any unused service-account permissions.
5. Never add key JSON or encoded credentials to source control, Docker build
   arguments, CI logs, or application logs.

## Remove a committed key from Git history

History rewriting is disruptive. Coordinate with every repository collaborator
first; rotation is still required because rewriting history does not invalidate
a leaked key.

1. Install `git-filter-repo` using its official installation instructions.
2. From a fresh clone, remove the exact committed key path from all refs. Replace
   the example path with the key's repository-relative path:

   ```sh
   git filter-repo --path path/to/exposed-key.json --invert-paths
   ```

   If the key was committed at a different path, replace that argument with the
   exact repository-relative path. Repeat `--path` for each committed copy.

3. Verify the removal with `git log --all --full-history -- <key-path>` and a
   repository-wide history scan for service-account JSON.
4. Force-push rewritten branches and tags only after coordinating the rewrite.
   Collaborators must discard old clones and freshly clone the rewritten
   repository; merging old history can reintroduce the key.
5. Open a GitHub Support sensitive-data removal request if cached views or
   pull-request references still expose the secret.

The starter repository contained hardcoded credential configuration in its
original server source, but no service-account key file was tracked in the
current repository snapshot. Verify the remote history independently before
deciding whether a history rewrite is needed.
