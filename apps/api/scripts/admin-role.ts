// Grants or revokes the admin role. Run on the server, never exposed over HTTP:
//   pnpm admin:grant someone@example.com
//   pnpm admin:revoke someone@example.com
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

const [action, rawEmail] = process.argv.slice(2);
if ((action !== 'grant' && action !== 'revoke') || !rawEmail) {
  console.error('usage: admin-role.ts <grant|revoke> <email>');
  process.exit(1);
}
const email = rawEmail.trim().toLowerCase();
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

try {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    console.error(`No account with email ${email}. Register first, then grant.`);
    process.exitCode = 1;
  } else {
    const role = action === 'grant' ? 'ADMIN' : 'PLAYER';
    await prisma.user.update({ where: { id: user.id }, data: { role } });
    console.log(`${user.username} <${email}> is now ${role}`);
  }
} finally {
  await prisma.$disconnect();
}
