## Hunter Logic Backend
The API and grading service for Hunter Logic, a courseware platform for symbolic logic classes. It regrades every submission on the server, and it is the home of the logic engine that checks natural deduction proofs, truth tables, and symbolizations in propositional and predicate logic.

[![license gpl v3](https://img.shields.io/badge/license-gpl%20v3-blue)](LICENSE)
[![node 22.23.4](https://img.shields.io/badge/node-22.23.4-339933)](https://nodejs.org)
[![express 4](https://img.shields.io/badge/express-4-black)](https://expressjs.com)
[![postgresql](https://img.shields.io/badge/postgresql-sequelize-4169e1)](https://www.postgresql.org)

Grading logic is shared with the frontend through a single logic-engine package. The student and instructor web app lives in [Frontend Logic](https://github.com/m-ades/frontend-logic), which lists everything the app offers.

## Getting started

Requires Node 22.23.4 and PostgreSQL with `citext`.

```bash
git clone https://github.com/m-ades/backend-logic.git
cd backend-logic
npm install
npm run dev
```

`.env`:

```dotenv
PORT=3000
DB_HOST=localhost
DB_PORT=5432
DB_NAME=logic_app
DB_USER=postgres
DB_PASSWORD=postgres
DB_SSL=false
JWT_SECRET=
CORS_ORIGIN=http://localhost:5173
```

Tables are not created on start. Build them from the Sequelize models in `models`, and hash admin passwords with `hashPassword` from `utils/passwords.js`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the server and restarts on file changes |
| `npm start` | Runs the server |
| `npm test` | Runs the Jest suites in `__tests__` |
| `npm run typecheck` | Checks the types in the engine and validators |
| `npm run export:logic-engine` | Builds and packs the engine and installs it in the frontend |
| `npm run test:parity` | Checks that the frontend's copy matches the engine source |

## Working on the logic engine

The engine source lives in `packages/logic-engine`, and the frontend installs a packed copy from its `vendor` folder. After a change:

```bash
npm test
npm run export:logic-engine -- ../frontend-logic
npm run test:parity -- ../frontend-logic
```

## Contributing

We welcome contributions from anyone, especially students and instructors of symbolic logic. Feel free to open issues or suggestions, making sure to pick the bug report or feature request template.

Pull requests should branch from `master`, fill in the pull request template, and pass `npm test` before you ask for review.

## Security vulnerability reporting

To report a vulnerability privately, use the **Report a vulnerability** button on the [frontend repository's](https://github.com/m-ades/frontend-logic/security) **Security** tab, and include what you found and the steps to reproduce it.

---

Licensed under [GPL v3](LICENSE). Uses code from [LogicPenguin](https://github.com/frabjous/logicpenguin) by Kevin Klement (GPL v3).
