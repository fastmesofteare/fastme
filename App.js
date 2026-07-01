import React, { useEffect, useState } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import SplashScreen from './SplashScreen';
import Login from './auth/login';
import CreateAccount from './auth/create_account';
import NavBar from './navigatorBar/navBar';

import { supabase } from './confi/supabase';
const Stack = createNativeStackNavigator();

export default function App() {
  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState(null);

useEffect(() => {
  const checkUser = async () => {
    const { data: { user } } = await supabase.auth.getUser();

    console.log('Initial user:', user?.email);

    setUser(user);
    setInitializing(false);
  };

  checkUser();

  const { data: { subscription } } =
    supabase.auth.onAuthStateChange((event, session) => {
      console.log('AUTH EVENT:', event);
      console.log('SESSION USER:', session?.user?.email);

      setUser(session?.user || null);
    });

  return () => subscription?.unsubscribe();
}, []);

  if (initializing) {
    return <SplashScreen />;
  }

  return (
    <NavigationContainer>
      <Stack.Navigator
        screenOptions={{ headerShown: false }}
      >
        {user ? (
          <Stack.Screen 
            name="NavBar" 
            component={NavBar}
            options={{ animationEnabled: false }}
          />
        ) : (
          <>
            <Stack.Screen 
              name="Login" 
              component={Login}
              options={{ animationEnabled: false }}
            />
            <Stack.Screen 
              name="Signup" 
              component={CreateAccount}
            />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
