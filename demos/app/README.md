# DEMOS - Decentralized Civic Engagement Platform

DEMOS is a decentralized civic engagement platform that incorporates gamification elements inspired by Duolingo and design patterns from social media. The platform enables users to create and manage initiatives and polls, collect signatures, and participate in civic initiatives.

## Features

- User authentication with email verification and CAPTCHA
- Proposal and survey creation and management
- Signature collection for initiatives
- Location and organization tagging system
- Personalized content based on user tags
- Gamification features (points, streaks, badges, leaderboards)
- Secure document storage
- Digital signatures with OpenPGP.js
- Transparent audit logs

## Tech Stack

- Next.js 14
- React 18
- Prisma ORM
- PostgreSQL
- TailwindCSS
- shadcn/ui
- Framer Motion
- NextAuth.js
- OpenPGP.js
- Secure storage solutions

## Getting Started

### Prerequisites

- Node.js 18 or later
- PostgreSQL database

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/yourusername/demos.git
   cd demos
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Set up environment variables:
   Create a `.env` file in the root directory with the following variables:
   ```
   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/demos?schema=public"
   NEXTAUTH_SECRET="your-nextauth-secret-key-here"
   NEXTAUTH_URL="http://localhost:3000"
   ```

4. Initialize the database:
   ```bash
   npx prisma db push
   ```

5. Run the development server:
   ```bash
   npm run dev
   ```

6. Open [http://localhost:3000](http://localhost:3000) in your browser to see the application.

## Project Structure

- `/app`: Next.js app router pages and API routes
- `/components`: Reusable React components
- `/lib`: Utility functions and shared code
- `/prisma`: Database schema and migrations
- `/public`: Static assets
- `/hooks`: Custom React hooks

## License

This project is licensed under the MIT License - see the LICENSE file for details.