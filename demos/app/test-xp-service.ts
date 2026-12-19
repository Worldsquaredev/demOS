import { PrismaClient } from './lib/prisma-mock';
import { getPrismaClient } from './lib/prisma-mock';
import { ActivityType } from './lib/gamification/gamification.types';
import { xpService } from './lib/gamification/xp-service';

const prisma = getPrismaClient();

async function testXPService() {
  try {
    // Get a test user (replace with an actual user ID from your database)
    const user = await prisma.user.findFirst();
    
    if (!user) {
      console.error('No users found in database');
      return;
    }
    
    console.log(`Testing XP service with user: ${user.id}`);
    console.log(`Initial XP: ${user.xp}, Level: ${user.level}`);
    
    // Award XP for a daily visit
    const result = await xpService.awardXP(
      user.id, 
      ActivityType.DAILY_VISIT, 
      { timestamp: new Date() }
    );
    
    console.log('XP awarded successfully!');
    console.log('Result:', JSON.stringify(result, null, 2));
    
    // Get updated user data
    const updatedUser = await prisma.user.findUnique({
      where: { id: user.id }
    });
    
    console.log(`Updated XP: ${updatedUser?.xp}, Level: ${updatedUser?.level}`);
    console.log(`Current streak: ${updatedUser?.currentStreak}`);
    
  } catch (error) {
    console.error('Error testing XP service:', error);
  } finally {
    await prisma.$disconnect();
  }
}

testXPService()
  .then(() => console.log('Test completed'))
  .catch(console.error);
