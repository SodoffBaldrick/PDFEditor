FROM nginx:1.27-alpine

# Static site configuration (gzip, security headers, /healthz endpoint)
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Application files — no build step, served as-is
COPY index.html app.js styles.css /usr/share/nginx/html/

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1

# nginx:alpine's default entrypoint runs nginx in the foreground
