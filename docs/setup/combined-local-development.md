# Running the combined CARE HMS repository

Use Docker with Compose for the backend and Node.js 24 for the frontend.
The bundled development fixtures contain fictional hospital and patient data.

From the repository root, build and start the backend services.

```sh
make build
make up
make migrate
make load-fixtures
```

Install the frontend packages and start its development server in another terminal.

```sh
npm --prefix frontend ci
make frontend
```

Open `http://localhost:4000`. The root `frontend` target points the UI at
`http://localhost:9000` and uses `http://localhost:4000` as its public URL. Set
`REACT_CARE_API_URL` explicitly when using another
development backend. For direct commands inside `frontend/`, create an ignored
`.env.local` containing `REACT_CARE_API_URL=http://localhost:9000` and
`REACT_PUBLIC_URL=http://localhost:4000`.

The fixture guide at `care/fixtures/fixtures.md` describes the synthetic staff
accounts and linked patient, booking, pharmacy and billing examples.
For the phone-lookup browser flows, enable
`MAINTAIN_PATIENT_PHONE_NUMBER_IDENTIFIER=true` in the backend environment before
loading fixtures. The integrated CI environment enables this setting too.

## Verification

```sh
make test
cd frontend
npm run typecheck
npm run lint
npm run test:unit
REACT_CARE_API_URL=http://localhost:9000 npm run build
npm run playwright:test
```

Lint checks source files in sequential batches of 100, then checks the original
browser-test/configuration scope. Each process has a 4 GB Node heap and uses the
existing ESLint rules. Default lint and `--fix` release the TypeScript program
between batches. Other CLI arguments use one original ESLint invocation to retain
global option semantics, so that fallback can need more memory. Type checking
also uses a 4 GB heap. Allow memory for the backend and browser alongside these
processes.

Re-run the browser setup projects after rebuilding the frontend. Their saved
authentication state includes the app version, so an older snapshot can produce
an update notification during a later test run.

Root GitHub Actions run the frontend checks and browser tests against the
backend source from the same checkout. Test artifacts contain only synthetic
data. The backend Docker context excludes frontend dependencies, builds and
saved browser authentication.

Stop the backend services when finished.

```sh
make down
```
