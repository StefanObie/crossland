# One Google service account reads every Association's Swim folder

Swim import fetches the Swim results file from Google Drive. To read a folder, the app needs Google credentials, and every Association either brings its own or shares one. We chose one app-wide service account, `swim-reader@biathlon-swim-importer.iam.gserviceaccount.com`, with its key held server-side. Each Association shares its Swim folder with that email, and an Association Admin registers the folder's link in Association settings. That keeps setup to one share and one paste, with no Google Cloud project per Association. Today there is a single Association, and race-day volunteers are not going to manage credentials.

The cost is that the service account can read every folder any Association has shared with it. The only thing tying a folder to an Association is the link the Association Admin registered. An Association Admin who learns another Association's folder link could register it and read that Association's swims. Folder links are unguessable but are passed around, so we accept this for now and narrow it: no two Associations can register the same Swim folder.

## Consequences

- The app needs a server-only service account key, which the repo did not have before.
- The unique Swim folder rule does not stop an Association Admin from registering another Association's subfolder, or a folder that Association has not registered yet.
- Moving to per-Association credentials closes the gap. It should happen before Associations that don't trust each other share the app.
