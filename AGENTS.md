# Publishing KEEL

When asked to publish from ChatGPT, use the installed GitHub app for this repository. Check the connected account, repository selection and current branch head before writing. A missing local `gh` login does not mean the app needs reconnecting. Use the existing installation while it has access. Avoid credential helpers tied to temporary directories and never store tokens in the project.

1. Fetch the target branch and check for other people's changes. If Git needs the environment's CA bundle, use `GIT_SSL_CAINFO="$SSL_CERT_FILE"` when that file is available. Keep certificate verification enabled.
2. Prepare and test the release locally. For simulator changes, run `npm run build` and include the generated `Keel.html`.
3. Use the app's Git data operations to create a tree based on the remote tree. Upload binary files and the large HTML as separate blobs. Read large files in chunks, combine their base64 content for each upload and verify each returned blob ID against Git.
4. Compare the resulting tree ID with `git rev-parse HEAD^{tree}` before publishing. Create the commit with the observed remote head as parent and update the branch with that expected head and force disabled. If the branch moved, fetch and reconcile the new changes.
5. Fetch again and verify the published commit and tree. If GitHub assigned a different commit ID, preserve the original local commits on a local branch before aligning the checkout. Only align a clean checkout with an identical tree.
