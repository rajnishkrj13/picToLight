# Smart Warehouse OS

A PostgreSQL-backed warehouse application with a React interface and a NestJS REST API. The same stock journal serves standalone warehouse operations, employee material issues and ERP-connected delivery. The local Windows setup uses a separate PostgreSQL cluster.

## Windows executable

Run `release/Smart-Warehouse-OS-Windows-x64.exe` on a 64-bit Windows PC. It contains the app, Node.js and PostgreSQL. On first launch it prepares an empty warehouse workspace and opens the app in the default browser. Use workspace code `WAREHOUSE`, username `admin`, and the generated password in `%LOCALAPPDATA%\SmartWarehouseOS\data\Sign-in.txt`. The launcher prints the address and the sign-in file location. Press Enter in the launcher window to stop the app.

The local database is saved in `%LOCALAPPDATA%\SmartWarehouseOS\data` and is reused on subsequent launches. Copying the executable to another PC creates a separate workspace there. For MQTT or ERP configuration, put the settings from the [operations guide](docs/Operations.md) in `integrations.env` in that data directory.

To rebuild the executable, use `npm run package:windows` from Windows x64 with the project dependencies installed and PostgreSQL 16 available. The packager uses the Node.js executable running npm. Set `SWOS_NODE_LICENSE` to the matching Node.js license file and `SWOS_CRT_DIR` to a directory containing the app-local Microsoft Visual C++ x64 runtime DLLs. `PG_BIN` can select a PostgreSQL installation outside the default path. [Microsoft C++ deployment documentation](https://learn.microsoft.com/en-us/cpp/windows/deployment-in-visual-cpp?view=msvc-170)

## Open the training workspace

Open [Smart Warehouse OS](http://127.0.0.1:4170). Training workspace code is `ATLAS`. Local credentials are in `.local/access.txt`. Start the database with `npm run local` and application with `npm start` after a build.

The training site includes three warehouses and a pending five-bolt request against an opening tray of 20. Sign in as the administrator, open that request and approve it. Switch to the requester to collect by QR or use an authorized counter issue. Check the stock and material ledgers after confirmation.

## Build and verify

```powershell
npm ci
npm run setup
npm run build
npm test
npm start
```

In another terminal, run `npx playwright test` against the local server with Chrome installed. Tests create isolated tenant fixtures in the configured development database. On Windows, after building, run `node scripts/verify-fresh.cjs` to run the same checks in a new scratch cluster. For the isolated Windows cluster, `node scripts/restore-check.cjs` dumps the database, restores to a new scratch database, checks the restored journal, then drops the scratch copy.

- [Architecture, dependencies, ER diagram and phase gates](docs/Architecture.md)
- [API design](docs/API.md) and [generated OpenAPI JSON](http://127.0.0.1:4170/docs-json)
- [Prisma schema](prisma/schema.prisma) and [PostgreSQL migration](prisma/migrations/0001_warehouse/migration.sql)
- [Administrator and deployment guide](docs/Operations.md)
- [Warehouse operator guide](docs/User-guide.md)
- [MQTT, TallyPrime and SAP integration guide](docs/Integrations.md)
- [Acceptance coverage and remaining gaps](docs/Acceptance.md)
