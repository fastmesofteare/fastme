// navBar.js

import React from "react";
import {
  View,
  Text,
  StyleSheet,
  Platform,
  Pressable,
} from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { CommonActions } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { supabase } from "../confi/supabase";
import VerificationScreen from "../screens/VerificationScreen";
import { useTheme } from "../context/ThemeContext";

// ======================================================
// PAGES
// ======================================================

import Home from "../pages/home";
import Posts from "../pages/news";
import ChatListScreen from "../pages/ChatListScreen";
import Profile from "../pages/profile";
import Settings from "../pages/settings";
import ChatScreen from "../pages/ChatScreen";
import MyRequests from "../pages/MyRequests";
import ReceivedRequests from "../pages/ReceivedRequests";
import CompleteProfile from "../screens/CompleteProfile";
import SinglePostScreen from "../screens/SinglePostScreen";

// ======================================================
// STORES / CHAT STATE
// ======================================================

import {
  getCurrentOpenChat,
  subscribeCurrentOpenChat,
} from "../utils/chatState";

// ======================================================
// NAVIGATORS
// ======================================================

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

// ======================================================
// HOME STACK
// ======================================================

function HomeStack() {
  const { colors } = useTheme();

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: {
          backgroundColor: colors.background,
        },
      }}
    >
      <Stack.Screen name="HomeScreen" component={Home} />
      <Stack.Screen name="MyRequests" component={MyRequests} />
      <Stack.Screen
        name="CompleteProfile"
        component={CompleteProfile}
      />
      <Stack.Screen
        name="ReceivedRequests"
        component={ReceivedRequests}
      />
      <Stack.Screen
        name="ServiceRequestScreen"
        component={Home}
      />
      <Stack.Screen
        name="UserProfile"
        component={Profile}
      />
      <Stack.Screen
        name="SinglePostScreen"
        component={SinglePostScreen}
      />
    </Stack.Navigator>
  );
}

// ======================================================
// POSTS STACK
// ======================================================

function PostsStack() {
  const { colors } = useTheme();

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: {
          backgroundColor: colors.background,
        },
      }}
    >
      <Stack.Screen name="PostsFeed" component={Posts} />
      <Stack.Screen name="SinglePostScreen" component={SinglePostScreen} />
      <Stack.Screen name="UserProfile" component={Profile} />
      <Stack.Screen name="ChatScreen" component={ChatScreen} />
      <Stack.Screen
        name="CompleteProfile"
        component={CompleteProfile}
      />
    </Stack.Navigator>
  );
}

// ======================================================
// CHAT STACK
// ======================================================

function ChatStack() {
  const { colors } = useTheme();

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: {
          backgroundColor: colors.background,
        },
      }}
    >
      <Stack.Screen
        name="ChatListScreen"
        component={ChatListScreen}
      />

      <Stack.Screen
        name="ChatScreen"
        component={ChatScreen}
      />

      <Stack.Screen
        name="UserProfile"
        component={Profile}
      />
      <Stack.Screen
        name="SinglePostScreen"
        component={SinglePostScreen}
      />
      <Stack.Screen
        name="CompleteProfile"
        component={CompleteProfile}
      />
    </Stack.Navigator>
  );
}

// ======================================================
// PROFILE STACK
// ======================================================

function ProfileStack() {
  const { colors } = useTheme();

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: {
          backgroundColor: colors.background,
        },
      }}
    >
      <Stack.Screen
        name="OwnProfile"
        component={Profile}
        initialParams={{ userId: null }}
      />

      <Stack.Screen
        name="UserProfile"
        component={Profile}
      />

      <Stack.Screen
        name="SinglePostScreen"
        component={SinglePostScreen}
      />

      <Stack.Screen
        name="ChatScreen"
        component={ChatScreen}
      />

      <Stack.Screen
        name="Verification"
        component={VerificationScreen}
        options={{
          headerShown: false,
        }}
      />

      <Stack.Screen
        name="Settings"
        component={Settings}
      />
      <Stack.Screen
        name="CompleteProfile"
        component={CompleteProfile}
      />
    </Stack.Navigator>
  );
}

// ======================================================
// ANIMATED TAB BUTTON
// ======================================================

function AnimatedTabButton({
  route,
  index,
  state,
  descriptors,
  navigation,
  colors,
  isDark,
  totalUnread,
  isViewingOtherProfile,
  isOnChatScreen,
  tabWidth,
}) {
  const { options } = descriptors[route.key];

  const isFocused = state.index === index;

  const shouldNotHighlight =
    isViewingOtherProfile ||
    (route.name === "Chat" && isOnChatScreen);

  const isActive = shouldNotHighlight
    ? false
    : isFocused;

  // ----------------------------------------------------
  // Press animation
  // ----------------------------------------------------

  const pressed = useSharedValue(0);

  const pressAnimatedStyle = useAnimatedStyle(() => {
    return {
      transform: [
        {
          scale: interpolate(
            pressed.value,
            [0, 1],
            [1, 0.90]
          ),
        },
      ],
    };
  });

  // ----------------------------------------------------
  // Active icon animation
  // ----------------------------------------------------

  const activeProgress = useSharedValue(
    isActive ? 1 : 0
  );

  React.useEffect(() => {
    activeProgress.value = withTiming(
      isActive ? 1 : 0,
      {
        duration: 140,
        easing: Easing.out(Easing.cubic),
      }
    );
  }, [isActive, activeProgress]);

  const iconAnimatedStyle = useAnimatedStyle(() => {
    return {
      transform: [
        {
          scale: interpolate(
            activeProgress.value,
            [0, 1],
            [1, 1.09]
          ),
        },
      ],
      opacity: interpolate(
        activeProgress.value,
        [0, 1],
        [0.86, 1]
      ),
    };
  });

  const activeBackgroundAnimatedStyle = useAnimatedStyle(() => {
    return {
      opacity: activeProgress.value,
    };
  });

  // ----------------------------------------------------
  // Icon Selection
  // ----------------------------------------------------

  let iconName = "ellipse-outline";

  switch (route.name) {
    case "Home":
      iconName = isActive
        ? "people"
        : "people-outline";
      break;

    case "Chat":
      iconName = isActive
        ? "create"
        : "pencil-outline";
      break;

    case "Posts":
      iconName = isActive
        ? "add-circle"
        : "add-circle-outline";
      break;

    case "Profile":
      iconName = isActive
        ? "person"
        : "person-outline";
      break;

    case "Settings":
      iconName = isActive
        ? "settings"
        : "settings-outline";
      break;
  }

  // ----------------------------------------------------
  // Press handlers
  // ----------------------------------------------------

  const onPressIn = () => {
    pressed.value = withTiming(1, {
      duration: 60,
      easing: Easing.out(Easing.quad),
    });
  };

  const onPressOut = () => {
    pressed.value = withTiming(0, {
      duration: 120,
      easing: Easing.out(Easing.quad),
    });
  };

  const onPress = () => {
    const event = navigation.emit({
      type: "tabPress",
      target: route.key,
      canPreventDefault: true,
    });

    if (
      !isFocused &&
      !event.defaultPrevented
    ) {
      navigation.navigate(route.name);
    }
  };

  const onLongPress = () => {
    navigation.emit({
      type: "tabLongPress",
      target: route.key,
    });
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={
        isFocused
          ? { selected: true }
          : {}
      }
      accessibilityLabel={
        options.tabBarAccessibilityLabel
      }
      testID={options.tabBarTestID}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={styles.tabButton}
    >
      <Animated.View
        style={[
          styles.tabAnimatedContent,
          pressAnimatedStyle,
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.activeTabBackground,
            {
              backgroundColor: isDark
                ? "rgba(255,255,255,0.09)"
                : "rgba(0,0,0,0.055)",
              width: Math.max(
                44,
                Math.min(tabWidth - 8, 58)
              ),
            },
            activeBackgroundAnimatedStyle,
          ]}
        />

        <Animated.View
          style={[
            styles.iconWrapper,
            iconAnimatedStyle,
          ]}
        >
          <Ionicons
            name={iconName}
            size={24}
            color={
              isActive
                ? colors.primary
                : colors.iconMuted
            }
          />

          {route.name === "Chat" &&
            totalUnread > 0 && (
              <View
                style={[
                  styles.tabBadge,
                  {
                    backgroundColor:
                      colors.primary,
                    borderColor: isDark
                      ? "#121212"
                      : "#FFFFFF",
                  },
                ]}
              >
                <Text
                  style={styles.tabBadgeText}
                >
                  {totalUnread > 99
                    ? "99+"
                    : totalUnread}
                </Text>
              </View>
            )}
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

// ======================================================
// CUSTOM FLOATING NAVBAR
// ======================================================

function CustomTabBar({
  state,
  descriptors,
  navigation,
  totalUnread,
  isViewingOtherProfile,
  isOnChatScreen,
}) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [barWidth, setBarWidth] = React.useState(0);

  const horizontalPadding = 12;
  const usableWidth = Math.max(
    0,
    barWidth - horizontalPadding * 2
  );

  const tabWidth =
    state.routes.length > 0
      ? usableWidth / state.routes.length
      : 0;

  const indicatorX = useSharedValue(
    state.index * tabWidth
  );

  React.useEffect(() => {
    if (!tabWidth) return;

    indicatorX.value = withTiming(
      state.index * tabWidth,
      {
        duration: 160,
        easing: Easing.out(Easing.cubic),
      }
    );
  }, [state.index, tabWidth, indicatorX]);

  const indicatorAnimatedStyle =
    useAnimatedStyle(() => {
      return {
        transform: [
          {
            translateX: indicatorX.value,
          },
        ],
      };
    });

  if (isOnChatScreen) {
    return null;
  }

  const dynamicBottom =
    Math.max(insets.bottom, 12) + (Platform.OS === "ios" ? 8 : 10);

  return (
    <View
      style={[
        styles.floatingBarWrapper,
        { bottom: dynamicBottom },
      ]}
      pointerEvents="box-none"
    >
      <View
        onLayout={(event) => {
          const width =
            event.nativeEvent.layout.width;

          if (width !== barWidth) {
            setBarWidth(width);
          }
        }}
        style={[
          styles.floatingBarContainer,
          {
            backgroundColor: isDark
              ? "rgba(18, 18, 18, 0.95)"
              : "rgba(255, 255, 255, 0.95)",
            borderColor: isDark
              ? "rgba(255, 255, 255, 0.1)"
              : "rgba(0, 0, 0, 0.08)",
            shadowColor: colors.shadow,
          },
        ]}
      >
        {barWidth > 0 && tabWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.slidingIndicator,
              {
                width: Math.max(
                  44,
                  Math.min(tabWidth - 8, 58)
                ),
                left:
                  horizontalPadding +
                  (tabWidth -
                    Math.max(
                      44,
                      Math.min(tabWidth - 8, 58)
                    )) /
                    2,
                backgroundColor: isDark
                  ? "rgba(255,255,255,0.09)"
                  : "rgba(0,0,0,0.055)",
              },
              indicatorAnimatedStyle,
            ]}
          />
        )}

        {state.routes.map((route, index) => (
          <AnimatedTabButton
            key={route.key}
            route={route}
            index={index}
            state={state}
            descriptors={descriptors}
            navigation={navigation}
            colors={colors}
            isDark={isDark}
            totalUnread={totalUnread}
            isViewingOtherProfile={
              isViewingOtherProfile
            }
            isOnChatScreen={isOnChatScreen}
            tabWidth={tabWidth}
          />
        ))}
      </View>
    </View>
  );
}

// ======================================================
// MAIN NAVBAR
// ======================================================

export default function Navbar() {
  const [
    isViewingOtherProfile,
    setIsViewingOtherProfile,
  ] = React.useState(false);

  const [
    isOnChatScreen,
    setIsOnChatScreen,
  ] = React.useState(false);

  const [
    currentOpenChat,
    setCurrentOpenChatState,
  ] = React.useState(
    getCurrentOpenChat()
  );

  React.useEffect(() => {
    const unsubscribe =
      subscribeCurrentOpenChat((id) => {
        setCurrentOpenChatState(id);
      });

    return unsubscribe;
  }, []);

  const [
    currentUserId,
    setCurrentUserId,
  ] = React.useState(null);

  const [
    totalUnread,
    setTotalUnread,
  ] = React.useState(0);

  const unreadChannelRef =
    React.useRef(null);

  const fetchTotalUnread =
    React.useCallback(
      async (userId) => {
        if (!userId) {
          setTotalUnread(0);
          return;
        }

        try {
          const {
            count,
            error,
          } = await supabase
            .from("chat_messages")
            .select("id", {
              count: "exact",
              head: true,
            })
            .eq("recipient_id", userId)
            .eq("is_read", false);

          if (error) {
            console.warn(
              "navBar: failed to fetch total unread count:",
              error.message
            );
            return;
          }

          setTotalUnread(count || 0);
        } catch (err) {
          console.warn(
            "navBar: fetchTotalUnread error:",
            err?.message
          );
        }
      },
      []
    );

  React.useEffect(() => {
    let mounted = true;

    (async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (mounted) {
          setCurrentUserId(
            session?.user?.id || null
          );
        }
      } catch (err) {
        console.warn(
          "navBar: getSession failed:",
          err?.message
        );
      }
    })();

    const {
      data: authListener,
    } =
      supabase.auth.onAuthStateChange(
        (_event, session) => {
          setCurrentUserId(
            session?.user?.id || null
          );
        }
      );

    return () => {
      mounted = false;
      authListener?.subscription?.unsubscribe?.();
    };
  }, []);

  React.useEffect(() => {
    if (!currentUserId) {
      setTotalUnread(0);
      return;
    }

    fetchTotalUnread(currentUserId);

    if (unreadChannelRef.current) {
      supabase
        .removeChannel(
          unreadChannelRef.current
        )
        .catch(() => {});

      unreadChannelRef.current = null;
    }

    const channel = supabase
      .channel(
        `navbar-unread-${currentUserId}-${Date.now()}`
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chat_messages",
          filter:
            `recipient_id=eq.${currentUserId}`,
        },
        () => {
          fetchTotalUnread(
            currentUserId
          );
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "chat_messages",
          filter:
            `recipient_id=eq.${currentUserId}`,
        },
        () => {
          fetchTotalUnread(
            currentUserId
          );
        }
      )
      .subscribe();

    unreadChannelRef.current = channel;

    return () => {
      if (unreadChannelRef.current) {
        supabase
          .removeChannel(
            unreadChannelRef.current
          )
          .catch(() => {});

        unreadChannelRef.current = null;
      }
    };
  }, [
    currentUserId,
    fetchTotalUnread,
  ]);

  return (
    <Tab.Navigator
      initialRouteName="Home"
      tabBar={(props) => (
        <CustomTabBar
          {...props}
          totalUnread={totalUnread}
          isViewingOtherProfile={isViewingOtherProfile}
          isOnChatScreen={isOnChatScreen}
        />
      )}
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
      }}
    >
      {/* HOME TAB */}
      <Tab.Screen
        name="Home"
        component={HomeStack}
        listeners={() => ({
          focus: () => {
            setIsViewingOtherProfile(false);
            setIsOnChatScreen(false);
          },
        })}
      />

      {/* CHAT TAB */}
      <Tab.Screen
        name="Chat"
        component={ChatStack}
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            e.preventDefault();

            navigation.dispatch(
              CommonActions.reset({
                index: 0,
                routes: [
                  {
                    name: "Chat",
                    state: {
                      routes: [{ name: "ChatListScreen" }],
                    },
                  },
                ],
              })
            );

            setIsOnChatScreen(false);
            setIsViewingOtherProfile(false);
          },

          focus: () => {
            setTimeout(() => {
              try {
                const navState = navigation.getState();
                const chatStackState = navState?.routes?.find(
                  (r) => r.name === "Chat"
                )?.state;

                const currentRoute =
                  chatStackState?.routes?.[chatStackState?.index || 0];

                setIsOnChatScreen(currentRoute?.name === "ChatScreen");
              } catch (error) {
                console.warn("Chat focus error:", error);
              }
            }, 0);

            setIsViewingOtherProfile(false);
          },

          state: ({ data }) => {
            try {
              const chatStackState = data?.state?.routes?.find(
                (r) => r.name === "Chat"
              )?.state;

              if (chatStackState?.routes) {
                const currentRoute =
                  chatStackState.routes[chatStackState.index];

                setIsOnChatScreen(currentRoute?.name === "ChatScreen");
              }
            } catch (error) {
              console.warn("Chat state error:", error);
            }
          },
        })}
      />

      {/* POSTS TAB (uses PostsStack to keep SinglePostScreen & UserProfile on the same stack) */}
      <Tab.Screen
        name="Posts"
        component={PostsStack}
        listeners={({ navigation }) => ({
          focus: () => {
            setIsViewingOtherProfile(false);
            setIsOnChatScreen(false);
          },
        })}
      />

      {/* PROFILE TAB */}
      <Tab.Screen
        name="Profile"
        component={ProfileStack}
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            e.preventDefault();

            navigation.navigate("Profile", {
              screen: "OwnProfile",
            });

            setIsViewingOtherProfile(false);
          },

          focus: () => {
            setTimeout(() => {
              try {
                const navState = navigation.getState();
                const profileStackState = navState?.routes?.find(
                  (r) => r.name === "Profile"
                )?.state;

                const currentRoute =
                  profileStackState?.routes?.[profileStackState?.index || 0];

                setIsViewingOtherProfile(
                  currentRoute?.name === "UserProfile"
                );
              } catch (error) {
                console.warn("Profile focus error:", error);
              }
            }, 0);
          },

          state: ({ data }) => {
            try {
              if (!data?.state?.routes) return;

              const profileRoute = data.state.routes.find(
                (r) => r.name === "Profile"
              );

              if (profileRoute?.state) {
                const currentRoute =
                  profileRoute.state.routes[profileRoute.state.index];

                setIsViewingOtherProfile(
                  currentRoute?.name === "UserProfile"
                );
              }
            } catch (error) {
              console.warn("Profile state error:", error);
            }
          },
        })}
      />

      {/* SETTINGS TAB */}
      <Tab.Screen
        name="Settings"
        component={Settings}
        listeners={() => ({
          focus: () => {
            setIsViewingOtherProfile(false);
            setIsOnChatScreen(false);
          },
        })}
      />
    </Tab.Navigator>
  );
}

// ======================================================
// STYLES
// ======================================================

const styles = StyleSheet.create({
  floatingBarWrapper: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
  },
  floatingBarContainer: {
    position: "relative",
    flexDirection: "row",
    borderRadius: 30,
    height: 56,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "space-between",
    width: "80%",
    borderWidth: 1,
    shadowOffset: {
      width: 0,
      height: 6,
    },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 10,
    overflow: "hidden",
  },
  slidingIndicator: {
    position: "absolute",
    top: 5,
    bottom: 5,
    borderRadius: 25,
    zIndex: 0,
  },
  tabButton: {
    flex: 1,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 2,
  },
  tabAnimatedContent: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  activeTabBackground: {
    position: "absolute",
    height: 40,
    borderRadius: 20,
  },
  iconWrapper: {
    position: "relative",
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  tabBadge: {
    position: "absolute",
    top: -2,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 3,
    borderWidth: 1.5,
  },
  tabBadgeText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "800",
  },
});