import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from "react-native";
import { supabase } from '../confi/supabase';

export default function ChatListScreen({ navigation }) {
  const [chats, setChats] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchChats();

    // Subscribe to new messages to update chat list
    const channel = supabase
      .channel("new-messages")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chat_messages",
        },
        () => {
          fetchChats();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  async function fetchChats() {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        Alert.alert("Error", "User not found. Please login again.");
        setLoading(false);
        return;
      }

      console.log("USER:", user);

      // Get all unique chats where the user is a participant
      const { data, error } = await supabase
        .from("chat_messages")
        .select("chat_id, created_at")
        .or(`sender_id.eq.${user.id},recipient_id.eq.${user.id}`)
        .order("created_at", { ascending: false });

      if (error) {
        console.log("ERROR:", error);
        Alert.alert("Error", `Failed to fetch chats: ${error.message}`);
      } else {
        // Remove duplicate chats and get latest message per chat
        const uniqueChats = {};
        data?.forEach((msg) => {
          if (!uniqueChats[msg.chat_id]) {
            uniqueChats[msg.chat_id] = msg;
          }
        });

        const chatList = Object.values(uniqueChats);
        console.log("CHATS:", chatList);
        setChats(chatList);
      }
    } catch (err) {
      Alert.alert("Error", err.message);
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <ActivityIndicator size="large" color="#007AFF" />
      </View>
    );
  }

  if (chats.length === 0) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <Text style={{ fontSize: 16, color: "#999" }}>No chats yet</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={chats}
        keyExtractor={(item) => item.chat_id}
        renderItem={({ item }) => (
          <TouchableOpacity
            onPress={() =>
              navigation.navigate("Chat", {
                chatId: item.chat_id,
              })
            }
            style={{
              padding: 16,
              borderBottomWidth: 1,
              borderColor: "#ddd",
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "600" }}>
              Chat {item.chat_id.slice(0, 8)}
            </Text>
            <Text style={{ fontSize: 12, color: "#999", marginTop: 4 }}>
              {new Date(item.created_at).toLocaleDateString()}
            </Text>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}