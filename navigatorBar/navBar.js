import React from "react";
import { View } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";

import Home from "../pages/home";
import Posts from "../pages/news";
import ChatList from "../pages/chat_list";
import Profile from "../pages/profile";
import Settings from "../pages/settings";
import CompleteProfile from "../pages/CompleteProfile";
import ChatScreen from "../screens/message_screen";

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function ChatStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
      }}
    >
      <Stack.Screen
        name="ChatList"
        component={ChatList}
      />
      <Stack.Screen
        name="ChatScreen"
        component={ChatScreen}
      />
    </Stack.Navigator>
  );
}

function ProfileStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
      }}
    >
      <Stack.Screen
        name="ProfileMain"
        component={Profile}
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

export default function Navbar() {
  return (
    <Tab.Navigator
      initialRouteName="Home"
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarShowLabel: false,
        tabBarHideOnKeyboard: true,

        tabBarStyle: {
          position: "absolute",

          left: 0,
          right: 0,
          bottom: 0,

          height: 75,

          backgroundColor: "#fff",

          borderTopLeftRadius: 22,
          borderTopRightRadius: 22,

          borderTopWidth: 0,

          elevation: 12,

          shadowColor: "#000",
          shadowOffset: {
            width: 0,
            height: -4,
          },
          shadowOpacity: 0.08,
          shadowRadius: 12,
        },

        tabBarIcon: ({ focused }) => {
          let iconName;

          switch (route.name) {
            case "Home":
              iconName = focused ? "home" : "home-outline";
              break;

            case "Posts":
              iconName = focused
                ? "newspaper"
                : "newspaper-outline";
              break;

            case "Chat":
              iconName = focused
                ? "chatbubble"
                : "chatbubble-outline";
              break;

            case "Profile":
              iconName = focused
                ? "person"
                : "person-outline";
              break;

            default:
              iconName = "ellipse-outline";
          }

          return (
            <View
              style={{
                width: 46,
                height: 46,
                borderRadius: 14,
                justifyContent: "center",
                alignItems: "center",
                backgroundColor: focused
                  ? "rgba(235,79,163,0.15)"
                  : "transparent",
              }}
            >
              <Ionicons
                name={iconName}
                size={24}
                color={focused ? "#EB4FA3" : "#8E8E93"}
              />
            </View>
          );
        },
      })}
    >
      <Tab.Screen
        name="Home"
        component={Home}
      />

      <Tab.Screen
        name="Posts"
        component={Posts}
      />

      <Tab.Screen
        name="Chat"
        component={ChatStack}
      />

      <Tab.Screen
        name="Profile"
        component={ProfileStack}
      />
    </Tab.Navigator>
  );
}