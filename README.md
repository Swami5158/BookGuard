# WanderLust

WanderLust is a full-stack web application for discovering, creating, and reviewing property listings.

## Tech Stack

* Node.js
* Express.js
* MongoDB Atlas
* Mongoose
* EJS / EJS-Mate
* Passport.js
* Express Session
* Cloudinary
* Redis
* Mapbox
* Docker
* Docker Compose
* Nodemon

---

## Setup on a New Device

### 1. Install Required Software

Install:

* Git
* Node.js `22.17.1`
* Docker Desktop

---

### 2. Clone the Repository

```bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
cd MajorProject1
```

---

### 3. Create `.env`

Create a `.env` file in the root directory.

Add the required environment variables:

```env
ATLAS_DB_URL=your_mongodb_atlas_connection_string

SECRET=your_session_secret

CLOUD_NAME=your_cloudinary_cloud_name
CLOUD_API_KEY=your_cloudinary_api_key
CLOUD_API_SECRET=your_cloudinary_api_secret

REDIS_URL=your_redis_connection_url

MAP_TOKEN=your_mapbox_token
```

Replace the values with the actual credentials.

**Never commit `.env` to GitHub.**

---

# Running Without Docker

Install dependencies:

```bash
npm install
```

Run in development mode:

```bash
npm run dev
```

The application will be available at:

```text
http://localhost:8080
```

---

# Running With Docker

Make sure Docker Desktop is running.

Build and start the application using Docker Compose:

```bash
docker compose up --build
```

The application will be available at:

```text
http://localhost:8080
```

---

## Docker Development Setup

Docker Compose uses a bind mount so that changes made to the local project are reflected inside the container.

```yaml
volumes:
  - .:/app
  - /app/node_modules
```

The application runs using:

```text
npm run dev
```

which uses Nodemon.

Therefore, during development:

```text
Change code
    ↓
Save
    ↓
Nodemon detects the change
    ↓
Server automatically restarts
```

**Normal code changes do not require rebuilding the Docker image.**

---

## When to Rebuild the Docker Image

Rebuild when you change:

* `Dockerfile`
* `package.json`
* `package-lock.json`
* Installed dependencies
* Docker configuration

Use:

```bash
docker compose up --build
```

For normal JavaScript, EJS, CSS, or other application-code changes, simply save the file and Nodemon will restart the server.

---

## Useful Docker Commands

### Start

```bash
docker compose up
```

### Start and rebuild

```bash
docker compose up --build
```

### Stop

```bash
docker compose down
```

### View running containers

```bash
docker ps
```

### View all containers

```bash
docker ps -a
```

### View images

```bash
docker images
```

### View logs

```bash
docker compose logs
```

### Follow logs

```bash
docker compose logs -f
```

---

## Project Structure

```text
MajorProject1/
│
├── controllers/
├── init/
├── middleware/
├── models/
├── public/
├── routes/
├── utils/
├── views/
│
├── .dockerignore
├── .gitignore
├── Dockerfile
├── compose.yaml
├── app.js
├── cloudConfig.js
├── package.json
├── package-lock.json
└── schema.js
```

---

## External Services

### MongoDB Atlas

Used as the application's database.

```env
ATLAS_DB_URL=...
```

MongoDB does not need to be installed locally because the project uses MongoDB Atlas.

### Redis

Used for Redis-backed functionality, including rate limiting.

```env
REDIS_URL=...
```

### Cloudinary

Used for image storage.

```env
CLOUD_NAME=...
CLOUD_API_KEY=...
CLOUD_API_SECRET=...
```

### Mapbox

Used for maps and location functionality.

```env
MAP_TOKEN=...
```

---

## Git Workflow

After making changes:

```bash
git status
```

Stage changes:

```bash
git add .
```

Commit:

```bash
git commit -m "Describe your changes"
```

Push:

```bash
git push
```

---