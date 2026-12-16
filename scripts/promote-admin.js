#!/usr/bin/env node
// One-time admin seeding (plan §6.5): promote the ADMIN_EMAIL account to role "admin".
// Register that account through the app first, then run: npm run promote-admin
// Only ever writes the `role` field — no password/session knowledge needed.
import { requireEnv } from '../src/config/env.js';
import { connectToMongoDB, getCollection } from '../src/config/db.js';
import { COLLECTIONS } from '../src/config/constants.js';

const email = requireEnv('ADMIN_EMAIL').trim().toLowerCase();

const client = await connectToMongoDB();

try {
  const users = getCollection(COLLECTIONS.USERS);
  const user = await users.findOne({ email });

  if (!user) {
    console.error(`No user found with ADMIN_EMAIL=${email}.`);
    console.error('Register that account through the app first, then rerun npm run promote-admin.');
    process.exitCode = 1;
  } else if (user.role === 'admin') {
    console.log(`${email} is already an admin - nothing to do.`);
  } else {
    await users.updateOne({ _id: user._id }, { $set: { role: 'admin', updatedAt: new Date() } });
    console.log(`Promoted ${email} from "${user.role}" to admin.`);
  }
} finally {
  await client.close();
}
