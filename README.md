# Mero Wakil - AI Legal Research Assistant

AI-powered Nepali legal research assistant using RAG (Retrieval-Augmented Generation) for legal document Q&A.

## Features

- **Chat with Legal Documents**: Query Nepali legal documents using natural language
- **Multiple LLM Providers**: Support for OpenAI and Google Gemini
- **Vector Search**: Semantic search using ChromaDB and HuggingFace embeddings
- **PDF Export**: Generate legal documents in PDF format
- **Rate Limiting**: Built-in protection against API abuse

## Prerequisites

- Node.js 18+
- Docker & Docker Compose (for ChromaDB)
- OpenAI API key or Google Gemini API key

## Installation

```bash
# Clone the repository
git clone <repository-url>
cd merowakil-backend

# Install dependencies
npm install

# Copy environment variables
cp .env.example .env

# Configure your .env file with API keys
```

## Configuration

Edit `.env` file with your credentials:

```env
# LLM Provider (openai or gemini)
LLM_PROVIDER=openai

# OpenAI Configuration
OPENAI_API_KEY=your-openai-api-key
OPENAI_MODEL=gpt-4
OPENAI_EMBEDDING_MODEL=text-embedding-3-small

# Google Gemini Configuration
GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-pro

# ChromaDB Configuration
CHROMA_URL=http://localhost:8000

# Application
PORT=3000
```

## Development

```bash
# Start ChromaDB
docker-compose up -d

# Run development server with hot reload
npm run dev

# Run tests
npm run test

# Run tests with coverage
npm run test:coverage
```

## Production Build

```bash
# Build TypeScript
npm run build

# Start production server
npm start
```

## Deployment to EC2

### 1. Launch EC2 Instance
- Ubuntu 22.04 LTS recommended
- Open ports: 80, 443, 3000, 8000

### 2. Install Dependencies
```bash
sudo apt update
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs docker.io docker-compose
```

### 3. Upload and Setup
```bash
# Upload project to EC2
scp -r -i your-key.pem /path/to/merowakil-backend ubuntu@your-ec2-ip:/home/ubuntu/

# SSH into EC2
ssh -i your-key.pem ubuntu@your-ec2-ip

# Start ChromaDB
cd merowakil-backend
docker-compose up -d

# Install dependencies and build
npm install
npm run build
```

### 4. Process Management with PM2
```bash
sudo npm install -g pm2
pm2 start dist/index.js --name merowakil
pm2 startup
pm2 save
```

### 5. Nginx Reverse Proxy (Optional)
```bash
sudo apt install nginx
# Configure nginx to proxy requests to localhost:3000
```

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/chat` | Chat with legal documents |
| POST | `/api/export/pdf` | Export response to PDF |
| GET | `/api/health` | Health check |

### Chat Request
```bash
curl -X POST http://localhost:3000/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "What are the provisions for property law in Nepal?"}'
```

## Project Structure

```
merowakil-backend/
├── src/
│   ├── index.ts           # Main entry point
│   ├── config/            # Configuration
│   ├── middleware/        # Custom middleware
│   ├── routes/           # API routes
│   ├── services/         # Business logic
│   └── types/            # TypeScript types
├── tests/                # Unit & integration tests
├── scripts/              # Utility scripts
├── docker-compose.yml    # ChromaDB setup
├── package.json
└── tsconfig.json
```

## Tech Stack

- **Runtime**: Node.js
- **Framework**: Hono
- **Language**: TypeScript
- **Database**: ChromaDB (Vector DB)
- **LLM**: OpenAI / Google Gemini
- **Testing**: Vitest
- **Container**: Docker

## License

MIT
