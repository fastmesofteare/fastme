// App.js
import './services/notificationBackgroundTask';
import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import NetInfo from '@react-native-community/netinfo';
import {
  View,
  Text,
  StyleSheet,
  Platform,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import * as Notifications from 'expo-notifications';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import SplashScreen from './SplashScreen';
import Login from './auth/login';
import CreateAccount from './auth/create_account';
import NavBar from './navigatorBar/navBar';
import SinglePostScreen from './screens/SinglePostScreen';
import ResetPasswordScreen from './auth/ResetPasswordScreen';
import { supabase } from './confi/supabase';
import NotificationService from './services/notificationService';
import FloatingAIButton from './components/FloatingAIButton';
import FastmeAIChatModal from './components/FastmeAIChatModal';

import {
  navigationRef,
  flushPendingNavigation,
} from './navigatorBar/navigationRef';

import { registerNotificationActionTask } from './services/notificationBackgroundTask';
import { handleNotificationAction } from './services/notificationActions';
import { ThemeProvider } from './context/ThemeContext';
import { useProviderStore } from './store/useProviderStore';
import { CHAT_CATEGORY_ID } from './services/notificationConstants';


Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});
const Stack = createNativeStackNavigator();

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

export default function App() {
  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState(null);
  const [isOffline, setIsOffline] = useState(false);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);

  const receivedSubRef = useRef(null);
  const responseSubRef = useRef(null);
  const splashTimerRef = useRef(null);

  const providers = useProviderStore((s) => s.providers);
  const loadProviders = useProviderStore((s) => s.loadProviders);

  useEffect(() => {
    if (user?.id) {
      loadProviders(user.id);
    }
  }, [user?.id, loadProviders]);

  const onlineProvidersForAi = useMemo(() => {
    return (providers || []).filter((provider) => {
      if (provider?.last_seen) {
        return Date.now() - new Date(provider.last_seen).getTime() < ONLINE_WINDOW_MS;
      }
      return !!provider?.is_online;
    });
  }, [providers]);

  const handleAiSelectProvider = useCallback((provider, issueDescription) => {
    setIsAiModalOpen(false);
    if (navigationRef.isReady()) {
      navigationRef.navigate('NavBar', {
        screen: 'Home',
        params: {
          screen: 'HomeScreen',
          params: {
            autoBookSingleProvider: provider,
            description: issueDescription || '',
          },
        },
      });
    }
  }, []);

  const handleAiSearchTrade = useCallback(({ profession, description } = {}) => {
    setIsAiModalOpen(false);
    if (navigationRef.isReady()) {
      navigationRef.navigate('NavBar', {
        screen: 'Home',
        params: {
          screen: 'HomeScreen',
          params: {
            autoBroadcastTrade: profession,
            description: description || '',
          },
        },
      });
    }
  }, []);

  const bypassSplash = () => {
    if (splashTimerRef.current) {
      clearTimeout(splashTimerRef.current);
      splashTimerRef.current = null;
    }
    setInitializing(false);
  };

  useEffect(() => {
    async function setupChatAndPostNotifications() {
      try {
        await Notifications.setNotificationCategoryAsync(
          CHAT_CATEGORY_ID,
          [
            {
              identifier: 'inline_reply_action',
              buttonTitle: 'Reply',
              textInput: {
                submitButtonTitle: 'Send',
                placeholder: 'Type a reply...',
              },
              options: {
                opensAppToForeground: false,
              },
            },
          ]
        );

      } catch (error) {
        console.error('Notification category/channel setup error:', error);
      }
    }

    setupChatAndPostNotifications();
    registerNotificationActionTask();
  }, []);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOffline(!state.isConnected || state.isInternetReachable === false);
    });

    NetInfo.fetch().then((state) => {
      setIsOffline(!state.isConnected || state.isInternetReachable === false);
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    let mounted = true;

    const initializeAuthAndSplash = async () => {
      try {
        const initialNotificationResponse =
          await Notifications.getLastNotificationResponseAsync();

        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!mounted) return;

        const authenticatedUser = session?.user || null;
        setUser(authenticatedUser);

        if (initialNotificationResponse && authenticatedUser) {
          bypassSplash();
        } else {
          splashTimerRef.current = setTimeout(() => {
            if (mounted) {
              setInitializing(false);
            }
          }, 5200);
        }
      } catch (error) {
        if (mounted) {
          setUser(null);
          setInitializing(false);
        }
      }
    };

    initializeAuthAndSplash();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) {
        setUser(session?.user || null);
      }
    });

    return () => {
      mounted = false;

      if (splashTimerRef.current) {
        clearTimeout(splashTimerRef.current);
        splashTimerRef.current = null;
      }

      subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (initializing || !user) return;
    const t = setTimeout(() => flushPendingNavigation(), 50);
    return () => clearTimeout(t);
  }, [initializing, user]);

  useEffect(() => {
    if (!user?.id) {
      if (receivedSubRef.current) {
        receivedSubRef.current.remove();
        receivedSubRef.current = null;
      }

      if (responseSubRef.current) {
        responseSubRef.current.remove();
        responseSubRef.current = null;
      }

      return;
    }

    let mounted = true;

    const setupNotifications = async () => {
      try {
        if (!NotificationService?.initialize) {
          console.warn('⚠️ NotificationService is not ready or missing initialize');
          return;
        }

        await NotificationService.initialize(user.id);

        if (!mounted) return;

        if (receivedSubRef.current) {
          receivedSubRef.current.remove();
          receivedSubRef.current = null;
        }

        if (responseSubRef.current) {
          responseSubRef.current.remove();
          responseSubRef.current = null;
        }

        receivedSubRef.current =
        Notifications.addNotificationReceivedListener((notification) => {
          console.log(
            '🔔 Notification received while app is open:',
            notification.request.content
          );
        });

        responseSubRef.current =
          Notifications.addNotificationResponseReceivedListener((response) => {
            if (!mounted) return;
            handleNotificationAction(response, {
              source: 'listener',
              bypassSplash,
            });
          });

        const lastResponse =
          await Notifications.getLastNotificationResponseAsync();

        if (lastResponse && mounted) {
          handleNotificationAction(lastResponse, {
            source: 'last',
            bypassSplash,
          });
        }
      } catch (error) {
        console.error('Push notification setup error:', error);
      }
    };

    setupNotifications();

    return () => {
      mounted = false;

      if (receivedSubRef.current) {
        receivedSubRef.current.remove();
        receivedSubRef.current = null;
      }

      if (responseSubRef.current) {
        responseSubRef.current.remove();
        responseSubRef.current = null;
      }
    };
  }, [user?.id]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <View
            style={{
              flex: 1,
              paddingTop: isOffline
                ? Platform.OS === 'ios'
                  ? 70
                  : 40
                : 0,
            }}
          >
            {isOffline && (
              <View style={styles.offlineBanner}>
                <Icon
                  name="wifi-off"
                  size={16}
                  color="#FFFFFF"
                  style={{ marginRight: 6 }}
                />
                <Text style={styles.offlineBannerText}>
                  No internet connection
                </Text>
              </View>
            )}

            <NavigationContainer
              ref={navigationRef}
              onReady={flushPendingNavigation}
            >
              <Stack.Navigator screenOptions={{ headerShown: false }}>
                {initializing ? (
                  <Stack.Screen name="Splash" component={SplashScreen} />
                ) : user ? (
                  <>
                    <Stack.Screen name="NavBar" component={NavBar} />
                    <Stack.Screen name="SinglePostScreen" component={SinglePostScreen} />
                  </>
                ) : (
                  <>
                    <Stack.Screen name="Login" component={Login} />
                    <Stack.Screen name="Signup" component={CreateAccount} />
                    <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
                  </>
                )}
              </Stack.Navigator>
            </NavigationContainer>

            {user && !initializing && (
              <>
                <FloatingAIButton onPress={() => setIsAiModalOpen(true)} />
                <FastmeAIChatModal
                  visible={isAiModalOpen}
                  onClose={() => setIsAiModalOpen(false)}
                  availableProviders={onlineProvidersForAi}
                  onSelectProvider={handleAiSelectProvider}
                  onSearchTrade={handleAiSearchTrade}
                />
              </>
            )}
          </View>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  offlineBanner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    backgroundColor: '#E53E3E',
    paddingTop: Platform.OS === 'ios' ? 44 : 10,
    paddingBottom: 8,
    paddingHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  offlineBannerText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
});