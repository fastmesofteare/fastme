import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Image,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../confi/supabase";

export default function SendMessage({ navigation, route }) {
  const CHAT_ID = route?.params?.conversationId;
  const [CURRENT_USER_ID, setCurrentUserID] = useState(null);
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const flatListRef = useRef(null);

  useEffect(() => {
    // Get current authenticated user
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setCurrentUserID(user.id);
      }
    });
  }, []);

  useEffect(() => {
    if (!CHAT_ID || !CURRENT_USER_ID) {
      return;
    }

    // 1. Fetch initial historical messages
    fetchMessages();

    // 2. Set up Realtime listener to stream incoming messages instantly
    const messageSubscription = supabase
      .channel(`chat_room_${CHAT_ID}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${CHAT_ID}`,
        },
        (payload) => {
          setMessages((prev) => [...prev, payload.new]);
          setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
        }
      )
      .subscribe();

    // Cleanup subscription when leaving the screen
    return () => {
      supabase.removeChannel(messageSubscription);
    };
  }, [CHAT_ID, CURRENT_USER_ID]);

  // Fetch messages from Supabase
  const fetchMessages = async () => {
    try {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("conversation_id", CHAT_ID)
        .order("created_at", { ascending: true });

      if (error) throw error;
      if (data) setMessages(data);
    } catch (error) {
      console.error("Full Supabase Error:", JSON.stringify(error, null, 2));
    } finally {
      setLoading(false);
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: false }), 200);
    }
  };

  // Insert new message to Supabase
  const sendMessage = async () => {
    if (!message.trim()) return;

    const messageText = message;
    setMessage("");

    try {
      const { error } = await supabase.from("messages").insert([
        {
          conversation_id: CHAT_ID,
          sender_id: CURRENT_USER_ID,
          message: messageText,
        },
      ]);

      if (error) throw error;
    } catch (error) {
      console.error("Error sending message:", error.message);
    }
  };

  const renderItem = ({ item }) => {
    const isMe = item.sender_id === CURRENT_USER_ID;

    const formattedTime = new Date(item.created_at).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });

    return (
      <View
        style={[
          styles.messageContainer,
          { justifyContent: isMe ? "flex-end" : "flex-start" },
        ]}
      >
        <View
          style={[
            styles.bubble,
            { backgroundColor: isMe ? "#EB4FA3" : "#F1F1F1" },
          ]}
        >
          <Text style={{ color: isMe ? "#fff" : "#222", fontSize: 15 }}>
            {item.message}
          </Text>

          <Text
            style={{
              fontSize: 10,
              marginTop: 5,
              alignSelf: "flex-end",
              color: isMe ? "#fff" : "#777",
            }}
          >
            {formattedTime}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={25} />
        </TouchableOpacity>
        <Image
          source={{ uri: "https://i.pravatar.cc/150?img=5" }}
          style={styles.avatar}
        />
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>John Doe</Text>
          <Text style={styles.status}>Online</Text>
        </View>
        <Ionicons name="call-outline" size={23} />
      </View>

      {/* Messages Feed */}
      {loading ? (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <ActivityIndicator size="large" color="#EB4FA3" />
        </View>
      ) : (
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id.toString()}
          renderItem={renderItem}
          contentContainerStyle={{ padding: 15 }}
        />
      )}

      {/* Input Tray */}
      <View style={styles.inputContainer}>
        <TextInput
          placeholder="Type a message..."
          value={message}
          onChangeText={setMessage}
          style={styles.input}
          multiline
        />
        <TouchableOpacity onPress={sendMessage} style={styles.sendButton}>
          <Ionicons name="send" color="#fff" size={22} />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { 
    flex: 1, 
    backgroundColor: "#fff" 
  },
  header: { 
    flexDirection: "row", 
    alignItems: "center", 
    paddingHorizontal: 15, 
    paddingVertical: 12, 
    borderBottomWidth: 1, 
    borderBottomColor: "#eee" 
  },
  avatar: { 
    width: 45, 
    height: 45, 
    borderRadius: 22, 
    marginHorizontal: 12 
  },
  name: { 
    fontWeight: "700", 
    fontSize: 17 
  },
  status: { 
    color: "#4CAF50", 
    marginTop: 2, 
    fontSize: 13 
  },
  messageContainer: { 
    flexDirection: "row", 
    marginVertical: 5 
  },
  bubble: { 
    maxWidth: "80%", 
    padding: 12, 
    borderRadius: 18 
  },
  inputContainer: { 
    flexDirection: "row", 
    alignItems: "center", 
    padding: 10, 
    borderTopWidth: 1, 
    borderTopColor: "#eee", 
    backgroundColor: "#fff" 
  },
  input: { 
    flex: 1, 
    backgroundColor: "#F4F4F4", 
    borderRadius: 25, 
    paddingHorizontal: 15, 
    paddingVertical: 10, 
    maxHeight: 100 
  },
  sendButton: { 
    width: 48, 
    height: 48, 
    borderRadius: 24, 
    backgroundColor: "#EB4FA3", 
    justifyContent: "center", 
    alignItems: "center", 
    marginLeft: 10 
  },
});