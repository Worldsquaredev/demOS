import hybridStorage from '../lib/hybrid-storage';

async function main() {
  console.log('Seeding goal definitions...');

  const goalDefinitions = [
    // Engagement goals
    {
      id: 'first_sign',
      type: 'PROPOSALS_SIGNED',
      title: 'First Signature',
      description: 'Sign your first proposal',
      target: 1,
      xpReward: 50,
      repeatable: false,
      activityType: 'SIGNED_PROPOSAL',
      category: 'engagement',
      difficulty: 'EASY',
    },
    {
      id: 'five_comments',
      type: 'COMMENTS_MADE',
      title: 'Active Commenter',
      description: 'Leave 5 comments on proposals',
      target: 5,
      xpReward: 100,
      repeatable: true,
      activityType: 'COMMENTED',
      category: 'engagement',
      difficulty: 'MEDIUM',
      timeFrame: 'WEEKLY',
    },
    {
      id: 'three_day_streak',
      type: 'STREAK_MAINTAINED',
      title: 'Three Day Streak',
      description: 'Be active for 3 days in a row',
      target: 3,
      xpReward: 75,
      repeatable: true,
      category: 'achievement',
      difficulty: 'MEDIUM',
    },
    // Add more goal definitions as needed
  ];

  for (const goalDef of goalDefinitions) {
    await hybridStorage.store({
      ...goalDef,
      type: 'goal-definition',
      authorId: 'system',
    });
  }

  console.log('✅ Goal definitions seeded successfully');
}

main()
  .catch((e) => {
    console.error('Error seeding goal definitions:', e);
    process.exit(1);
  });
