# Price Crawler frontend

Precifica interface in React, TypeScript and Vite. Sign-in, registration and the session stay in Keycloak. Product monitorings use the API at `/api/v1`.

Requires Node 24.11.1 and npm 11.19.1.

```sh
npm ci
npm run build
npm run lint
docker build -t price-crawler-frontend-scaffold .
```

The public catalog lists published products, compares eligible offers, and reads price history without a session. The `entrepreneur` role manages its own monitorings, alert rules, notifications, and interest groups. `manager` and `admin` register offers, request collection and discovery, and decide reviews. `end_user` can sign in and see its own profile. An administrator is not created on this screen: the role is assigned in Keycloak.

The local database, Keycloak and the API are described in the [coordination repository](https://github.com/ravilock/price-crawler-spec-v2). Pull requests run locked installation, lint and build checks.
