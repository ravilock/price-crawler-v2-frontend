# Price Crawler frontend scaffold

Requires Node 24.11.1 and npm 11.19.1. This is a starter shell without product features or API calls.

```sh
npm ci
npm run build
npm run lint
docker build -t price-crawler-frontend-scaffold .
```

Shared database setup and cross-repository instructions are maintained in the [coordination repository](https://github.com/ravilock/price-crawler-spec-v2). Pull requests run locked installation, lint and build checks; remote workflow results are available in this repository's GitHub Actions once published.
