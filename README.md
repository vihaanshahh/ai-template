# AI Chat Template

A fully-featured AI chat application built with Next.js 15, Clerk authentication, Neon DB, and OpenRouter AI integration. Includes web scraping, search capabilities, and intelligent conversation management.

## Features

- **AI Chat Interface**: Beautiful, modern chat UI with streaming responses
- **Clerk Authentication**: Easy authentication with Clerk
- **Neon DB Integration**: Persistent conversation storage with PostgreSQL
- **Message Limits**: 10 free messages for unauthenticated users, unlimited for authenticated users
- **Web Search & Scraping**: Intelligent web search and content scraping capabilities
- **Memory Management**: Smart conversation history management with automatic summarization
- **Multiple AI Models**: Support for various AI models via OpenRouter (Gemini, GPT, Claude, etc.)
- **Dark Mode**: Built-in theme toggle
- **Agent Steps**: Real-time visualization of AI agent actions (thinking, searching, reading, etc.)

## Prerequisites

- Node.js 18+ and npm/pnpm/yarn
- Clerk account (free tier works)
- Neon DB account (free tier works)
- OpenRouter API key

## Setup Instructions

### 1. Clone and Install

```bash
cd "AI template"
npm install
# or
pnpm install
# or
yarn install
```

### 2. Set Up Clerk

1. Go to [Clerk Dashboard](https://dashboard.clerk.com)
2. Create a new application
3. Copy your **Publishable Key** and **Secret Key**
4. Add these to your `.env.local` file (see below)

### 3. Set Up Neon DB

1. Go to [Neon Console](https://console.neon.tech)
2. Create a new project
3. Copy your connection string (it should look like: `postgresql://user:password@host.neon.tech/dbname?sslmode=require`)
4. Run the database schema:

```bash
# Connect to your Neon database and run the schema
psql "your-connection-string" < db/schema.sql
```

Or use the Neon console SQL editor to paste and run the contents of `db/schema.sql`.

### 4. Get OpenRouter API Key

1. Go to [OpenRouter](https://openrouter.ai)
2. Sign up and get your API key
3. Add it to your `.env.local` file

### 5. Configure Environment Variables

Create a `.env.local` file in the root directory:

```env
# Clerk Authentication
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_your_publishable_key_here
CLERK_SECRET_KEY=sk_test_your_secret_key_here

# Neon Database
DATABASE_URL=postgresql://user:password@host.neon.tech/dbname?sslmode=require

# OpenRouter API
OPENROUTER_API_KEY=your_openrouter_api_key_here

# App URL (for local development)
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

### 6. Run the Development Server

```bash
npm run dev
# or
pnpm dev
# or
yarn dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Database Schema

The application uses the following tables:

- **conversations**: Stores conversation metadata
- **messages**: Stores individual messages with content, sources, and agent steps
- **user_sessions**: Tracks unauthenticated user message limits
- **conversation_summaries**: Stores summaries for long conversations

See `db/schema.sql` for the complete schema.

## Project Structure

```
AI template/
├── app/
│   ├── api/
│   │   ├── ai/
│   │   │   └── chat/          # Main AI chat endpoint
│   │   ├── scraper/           # Web scraping endpoints
│   │   └── session/           # Session management
│   ├── sign-in/               # Clerk sign-in page
│   ├── sign-up/               # Clerk sign-up page
│   ├── page.tsx               # Main chat interface
│   ├── layout.tsx             # Root layout with ClerkProvider
│   └── globals.css            # Global styles
├── components/
│   ├── ui/                    # UI components (shadcn/ui)
│   ├── theme-provider.tsx     # Theme provider
│   └── theme-toggle.tsx       # Theme toggle component
├── lib/
│   ├── ai-config.ts           # AI model configurations
│   ├── clerk.ts               # Clerk utilities
│   ├── db.ts                  # Neon DB connection
│   ├── conversation.ts        # Conversation management
│   ├── memory.ts              # Memory/summarization utilities
│   ├── session.ts             # Session management
│   └── utils.ts               # Utility functions
├── db/
│   └── schema.sql             # Database schema
└── middleware.ts              # Clerk middleware
```

## Features Explained

### Message Limits

- **Unauthenticated users**: 10 messages per session (tracked via cookies)
- **Authenticated users**: Unlimited messages with full conversation history
- Sessions persist for 30 days

### Memory Management

- Conversations are automatically loaded from the database
- Recent messages (last 6-10) are used for context
- Long conversations are automatically summarized to save tokens
- Summaries are stored in the database for future reference

### AI Capabilities

The AI can:
- Answer questions from its knowledge
- Search the web for current information
- Scrape and analyze specific websites
- Perform parallel searches for complex queries
- Extract and summarize information from multiple sources

## Customization

### Adding New AI Models

Edit `lib/ai-config.ts` to add new models:

```typescript
export const MODELS: Model[] = [
  { id: 'google/gemini-2.0-flash-001', name: 'Gemini 2.0 Flash', provider: 'Google', free: true },
  // Add your models here
]
```

### Changing Message Limits

Edit `lib/session.ts`:

```typescript
const MAX_UNAUTHENTICATED_MESSAGES = 10 // Change this value
```

### Adjusting Memory Limits

Edit `lib/conversation.ts` and `app/api/ai/chat/route.ts`:

```typescript
const MAX_HISTORY_CHARS = 4000 // Maximum characters in history
const MAX_CONTEXT_CHARS = 8000 // Maximum characters in search context
```

## Deployment

### Deploy to Vercel

1. Push your code to GitHub
2. Import the project in Vercel
3. Add all environment variables in Vercel dashboard
4. Deploy!

### Important Notes for Production

- Make sure to set `NEXT_PUBLIC_APP_URL` to your production URL
- Update Clerk callback URLs in Clerk dashboard
- Ensure your Neon DB connection string includes `sslmode=require`
- Consider setting up Clerk webhooks for user events (optional)

## Troubleshooting

### Database Connection Issues

- Verify your `DATABASE_URL` is correct
- Ensure your Neon project is not paused
- Check that the schema has been applied

### Authentication Issues

- Verify Clerk keys are correct
- Check that Clerk callback URLs are configured
- Ensure `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is set correctly

### API Errors

- Verify `OPENROUTER_API_KEY` is set
- Check OpenRouter dashboard for API usage and limits
- Ensure you have credits/quota available

## License

This is a template project. Use it freely for your own projects.

## Support

For issues related to:
- **Clerk**: [Clerk Documentation](https://clerk.com/docs)
- **Neon**: [Neon Documentation](https://neon.tech/docs)
- **OpenRouter**: [OpenRouter Documentation](https://openrouter.ai/docs)
