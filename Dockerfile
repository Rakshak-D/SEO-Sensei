FROM node:24-alpine AS build
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/index.html web/vite.config.ts web/tsconfig.json ./
COPY web/src src
COPY web/public public
RUN VITE_OPERATOR_ONLY=true npm run build

FROM python:3.12-slim
WORKDIR /app
COPY requirements-common.txt requirements-api.txt ./
RUN pip install --no-cache-dir -r requirements-api.txt && pip check
COPY backend backend
COPY render_app.py .
COPY --from=build /web/dist web/dist
USER 10001:10001
ENV PYTHONDONTWRITEBYTECODE=1
CMD ["python", "render_app.py"]
