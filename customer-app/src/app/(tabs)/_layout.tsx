import { Tabs } from 'expo-router/js-tabs';
import { ColorValue, Text } from 'react-native';
import { C } from '../../lib/theme';

const icon = (glyph: string) => ({ color }: { color: ColorValue }) => <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{
      headerStyle: { backgroundColor: C.maroon }, headerTintColor: C.white,
      tabBarActiveTintColor: C.maroon, tabBarInactiveTintColor: C.muted,
      sceneStyle: { backgroundColor: C.cream },
    }}>
      <Tabs.Screen name="index" options={{ title: 'MDJ Gold', tabBarLabel: 'Home', tabBarIcon: icon('◆') }} />
      <Tabs.Screen name="buy" options={{ title: 'Buy gold', tabBarLabel: 'Buy', tabBarIcon: icon('＋') }} />
      <Tabs.Screen name="redeem" options={{ title: 'Use at showroom', tabBarLabel: 'Redeem', tabBarIcon: icon('◎') }} />
      <Tabs.Screen name="history" options={{ title: 'History', tabBarIcon: icon('≡') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('●') }} />
    </Tabs>
  );
}
