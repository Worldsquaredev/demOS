# Socra Mobile UI Integration Guide

This guide explains how to integrate the Mobile UI Foundation components into your Socra pages and features.

## Overview

The Socra Mobile UI Foundation provides a set of responsive, touch-first UI components inspired by Duolingo and Facebook. These components are designed to work seamlessly across different screen sizes and provide a consistent user experience.

## Quick Start

### 1. Use the MobileLayoutWrapper

The easiest way to make your page mobile-friendly is to wrap it with the `MobileLayoutWrapper` component:

```tsx
import { MobileLayoutWrapper } from '@/components/mobile-ui';

export default function MyPage() {
  return (
    <MobileLayoutWrapper>
      <h1>My Page Content</h1>
      <p>This page is now mobile-friendly!</p>
    </MobileLayoutWrapper>
  );
}
```

### 2. Use Adaptive Components

Replace standard components with their adaptive counterparts:

```tsx
import { AdaptiveCard, AdaptiveGrid, GridItem } from '@/components/mobile-ui';

// Instead of a standard card or div
<AdaptiveCard
  title="My Card"
  subtitle="Card subtitle"
>
  Card content goes here
</AdaptiveCard>

// Instead of a standard grid or flex layout
<AdaptiveGrid
  columns={{
    mobile: 1,
    tablet: 2,
    desktop: 3
  }}
>
  <GridItem>Item 1</GridItem>
  <GridItem>Item 2</GridItem>
  <GridItem>Item 3</GridItem>
</AdaptiveGrid>
```

### 3. Add Touch Gestures

Add swipe gestures to enhance the mobile experience:

```tsx
import { Swipeable } from '@/components/mobile-ui';

<Swipeable
  onSwipeLeft={() => handleNextItem()}
  onSwipeRight={() => handlePreviousItem()}
>
  <div>Content that can be swiped</div>
</Swipeable>
```

### 4. Detect Mobile Devices

Use the `useMobileDetection` hook to conditionally render content based on the device type:

```tsx
import { useMobileDetection } from '@/hooks/useMobileDetection';

function MyComponent() {
  const { isMobileView, isMobileDevice } = useMobileDetection();
  
  return (
    <div>
      {isMobileView ? (
        <MobileVersion />
      ) : (
        <DesktopVersion />
      )}
    </div>
  );
}
```

## Accessibility Features

The Mobile UI Foundation includes built-in accessibility features:

1. Use the `AccessibilityProvider` to enable font size adjustments, high contrast mode, and reduced motion preferences.
2. Add the `skip-to-content` link for keyboard navigation.
3. Ensure all interactive elements have proper focus states.
4. Use semantic HTML elements and ARIA attributes.

## Best Practices

1. **Mobile-First Design**: Always design for mobile first, then enhance for larger screens.
2. **Touch Targets**: Make interactive elements at least 44x44px for easy tapping.
3. **Responsive Images**: Use responsive images to reduce data usage on mobile devices.
4. **Minimize Input**: Reduce the need for text input on mobile devices.
5. **Test on Real Devices**: Always test your UI on real mobile devices, not just browser emulators.

## Example Pages

Check out these example pages that demonstrate the Mobile UI Foundation:

1. `components/mobile-ui/sample-mobile-page.tsx` - A sample page with gamification elements
2. `events/mobile-page.tsx` - A mobile-optimized events page

## Gamification Elements

To add Duolingo-inspired gamification elements:

1. Use badges on cards and navigation items to show progress or notifications.
2. Add progress indicators to show completion status.
3. Use animations for celebrations and achievements.
4. Implement streaks and points systems.

## Navigation Patterns

The bottom navigation pattern is implemented in the `BottomNavigation` component:

```tsx
import { BottomNavigation } from '@/components/mobile-ui';

const navigationItems = [
  { name: 'Home', href: '/', icon: <HomeIcon /> },
  { name: 'Events', href: '/events', icon: <CalendarIcon /> },
  { name: 'Profile', href: '/profile', icon: <UserIcon />, badge: 2 }
];

<BottomNavigation items={navigationItems} />
```

## Further Resources

- Check the detailed documentation in `components/mobile-ui/README.md`
- See the sample implementation in `components/mobile-ui/sample-mobile-page.tsx`
- Explore the hooks in `hooks/useMobileDetection.ts` and `hooks/useGesture.ts`
