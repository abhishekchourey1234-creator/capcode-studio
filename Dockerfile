FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    fontconfig \
    fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
COPY server.js ./
COPY lib ./lib
COPY public ./public
COPY workspace/fonts ./workspace/fonts

RUN mkdir -p workspace/uploads workspace/exports workspace/frames workspace/music \
    && fc-cache -fv

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=10000
ENV LOW_MEMORY=1

EXPOSE 10000
CMD ["node", "--max-old-space-size=192", "server.js"]
