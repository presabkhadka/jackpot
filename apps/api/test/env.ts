// Point every integration test at the test database and a separate Redis DB.
// ConfigModule never overrides variables that are already set.
import { config } from 'dotenv';

config({ quiet: true });
const testDb = process.env.TEST_DATABASE_URL ?? 'postgresql://jackpot:jackpot@localhost:5434/jackpot_test';
process.env.DATABASE_URL = testDb;
const redis = new URL(process.env.REDIS_URL ?? 'redis://localhost:6380');
redis.pathname = '/1';
process.env.REDIS_URL = redis.toString();
process.env.NODE_ENV = 'test';
process.env.INITIAL_CREDITS = '1000';
process.env.SPIN_RATE_LIMIT_PER_SECOND = '10000';
process.env.AUTH_RATE_LIMIT_PER_MINUTE = '10000';
process.env.STRIPE_SECRET_KEY = 'sk_test_integration';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_integration_secret';
process.env.GOOGLE_CLIENT_ID = 'google-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'google-client-secret';
process.env.WEB_ORIGIN = 'http://localhost:3000';
