# Socra Mobile UI Foundation

This directory contains the Mobile UI Foundation components for the Socra platform. These components provide a responsive, touch-first UI inspired by Duolingo and Facebook.

## Components

### BottomNavigation

A mobile-friendly navigation bar that appears at the bottom of the screen on mobile devices. Inspired by popular mobile apps like Duolingo and Facebook.

```tsx
import { BottomNavigation } from '@/components/mobile-ui';

// Example usage
const navigationItems = [
  { name: 'Home', href: '/', icon: <HomeIcon /> },
  { name: 'Events', href: '/events', icon: <CalendarIcon /> },
  { name: 'Profile', href: '/profile', icon: <UserIcon />, badge: 2 }
];

<BottomNavigation items={navigationItems} />
```

### Swipeable

A component that detects swipe gestures and triggers callbacks. Useful for implementing swipe-based interactions like carousels, tab switching, etc.

```tsx
import { Swipeable } from '@/components/mobile-ui';

<Swipeable
  onSwipeLeft={() => console.log('Swiped left')}
  onSwipeRight={() => console.log('Swiped right')}
>
  <div>Swipe me!</div>
</Swipeable>
```

### ResponsiveLayout

A layout component that adapts to different screen sizes. Provides different layouts for mobile, tablet, and desktop views.

```tsx
import { ResponsiveLayout } from '@/components/mobile-ui';

<ResponsiveLayout
  header={<Header />}
  footer={<Footer />}
  navigationItems={navigationItems}
  sidebarContent={<Sidebar />}
>
  <main>Content goes here</main>
</ResponsiveLayout>
```

### AdaptiveCard

A card component that adapts its layout based on screen size. Supports badges, images, and footer content.

```tsx
import { AdaptiveCard } from '@/components/mobile-ui';

<AdaptiveCard
  title="Card Title"
  subtitle="Card Subtitle"
  badge="New"
  badgeColor="bg-primary"
  image="/path/to/image.jpg"
  footer={<CardFooter />}
>
  Card content goes here
</AdaptiveCard>
```

### AdaptiveGrid

A grid component that adapts its layout based on screen size. Automatically adjusts columns and spacing for different devices.

```tsx
import { AdaptiveGrid, GridItem } from '@/components/mobile-ui';

<AdaptiveGrid
  columns={{
    mobile: 1,
    tablet: 2,
    desktop: 3
  }}
  gap={{
    mobile: 4,
    tablet: 6,
    desktop: 8
  }}
>
  <GridItem>Item 1</GridItem>
  <GridItem>Item 2</GridItem>
  <GridItem>Item 3</GridItem>
</AdaptiveGrid>
```

### AccessibilityProvider

A provider component that adds accessibility features to your app, such as font size adjustments, high contrast mode, and reduced motion.

```tsx
import { AccessibilityProvider, useAccessibility } from '@/components/mobile-ui';

// Wrap your app with the provider
<AccessibilityProvider>
  <App />
</AccessibilityProvider>

// Use the hook in your components
function MyComponent() {
  const { fontSize, setFontSize, highContrast, toggleHighContrast } = useAccessibility();
  
  return (
    <div>
      <button onClick={() => setFontSize('large')}>Increase Font Size</button>
      <button onClick={toggleHighContrast}>Toggle High Contrast</button>
    </div>
  );
}
```

## Hooks

### useMobileDetection

A hook that detects if the current device is a mobile device. Uses both platform detection and screen size.

```tsx
import { useMobileDetection } from '@/hooks/useMobileDetection';

function MyComponent() {
  const { isMobileDevice, isMobileView, width, height } = useMobileDetection();
  
  return (
    <div>
      {isMobileView ? 'Mobile View' : 'Desktop View'}
    </div>
  );
}
```

### useGesture

A hook that handles touch gestures like swipe. Used by the Swipeable component.

```tsx
import { useGesture } from '@/hooks/useGesture';

function MyComponent() {
  const elementRef = React.useRef(null);
  const gesture = useGesture({ swipeThreshold: 50 });
  
  React.useEffect(() => {
    if (elementRef.current) {
      return gesture.attachGestureHandlers(elementRef.current);
    }
  }, []);
  
  return (
    <div ref={elementRef}>
      Swipe direction: {gesture.swipeDirection || 'none'}
    </div>
  );
}
```

## Example

See `sample-mobile-page.tsx` for a complete example of how to use these components together to create a mobile-friendly UI with gamification elements inspired by Duolingo.
