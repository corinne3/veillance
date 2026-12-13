import { MotionConfig } from 'motion/react';
import { ColorblindFilters } from './components/ColorblindFilters';
import { GuardianStoreProvider } from './lib/guardianStore';
import { RoomStoreProvider, useRoomStore } from './lib/roomStore';
import { useRoute } from './lib/router';
import { DeviceAppView } from './views/DeviceAppView';
import { NurseDashboardView } from './views/NurseDashboardView';
import { TokensAuditView } from './views/TokensAuditView';

function RoutedApp() {
  const route = useRoute();
  const { reducedMotionOverride } = useRoomStore();

  return (
    <MotionConfig reducedMotion={reducedMotionOverride ? 'always' : 'user'}>
      <ColorblindFilters />
      {route.view === 'device' ? (
        <DeviceAppView roomNumber={route.room} />
      ) : route.view === 'tokens' ? (
        <TokensAuditView />
      ) : (
        <NurseDashboardView />
      )}
    </MotionConfig>
  );
}

export function App() {
  return (
    <RoomStoreProvider>
      <GuardianStoreProvider>
        <RoutedApp />
      </GuardianStoreProvider>
    </RoomStoreProvider>
  );
}

export default App;
