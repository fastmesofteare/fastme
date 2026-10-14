// screens/SinglePostScreen.js
import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  Image,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../confi/supabase';
import { CommentsScreen } from './CommentsScreen';
import { useAuthStore } from '../store/useAuthStore';
import { useTheme } from '../context/ThemeContext';
import VerifiedBadge from '../components/VerifiedBadge';

const PINK_COLOR = '#EB4FA3';

export default function SinglePostScreen({ route, navigation }) {
  const { postId } = route.params || {};
  const { currentUser } = useAuthStore();
  const { colors } = useTheme();

  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);

  const handleGoBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('PostsFeed');
    }
    return true;
  }, [navigation]);

  // Intercept system/hardware back button when SinglePostScreen is active
  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => {
        handleGoBack();
        return true;
      };

      const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        onBackPress
      );

      return () => subscription.remove();
    }, [handleGoBack])
  );

  useEffect(() => {
    async function fetchPost() {
      if (!postId) return;

      try {
        setLoading(true);

        const { data, error } = await supabase
          .from('posts')
          .select(
            'id, caption, image_url, created_at, user_id, profile:profiles(id, full_name, avatar_url, is_verified)'
          )
          .eq('id', postId)
          .maybeSingle();

        if (error) throw error;

        setPost(data);
      } catch (err) {
        console.error('Error fetching single post:', err);
      } finally {
        setLoading(false);
      }
    }

    fetchPost();
  }, [postId]);

  const handleOpenUserProfile = (targetUserId) => {
    if (!targetUserId) return;
    try {
      navigation.push('UserProfile', { userId: targetUserId });
    } catch (_) {
      navigation.navigate('UserProfile', { userId: targetUserId });
    }
  };

  if (loading) {
    return (
      <SafeAreaView
        style={[
          styles.container,
          { backgroundColor: colors.background },
        ]}
      >
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={PINK_COLOR} />
        </View>
      </SafeAreaView>
    );
  }

  if (!post) {
    return (
      <SafeAreaView
        style={[
          styles.container,
          { backgroundColor: colors.background },
        ]}
      >
        <View
          style={[
            styles.header,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <TouchableOpacity onPress={handleGoBack}>
            <Ionicons
              name="arrow-back"
              size={24}
              color={colors.text}
            />
          </TouchableOpacity>

          <Text
            style={[
              styles.headerTitle,
              { color: colors.text },
            ]}
          >
            Post Not Found
          </Text>

          <View style={{ width: 24 }} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={[
        styles.container,
        { backgroundColor: colors.background },
      ]}
    >
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
      >
        <View
          style={[
            styles.header,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <TouchableOpacity onPress={handleGoBack}>
            <Ionicons
              name="arrow-back"
              size={24}
              color={colors.text}
            />
          </TouchableOpacity>

          <Text
            style={[
              styles.headerTitle,
              { color: colors.text },
            ]}
          >
            Post
          </Text>

          <View style={{ width: 24 }} />
        </View>

        <View
          style={[
            styles.postCard,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <View style={styles.authorRow}>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => handleOpenUserProfile(post.user_id || post.profile?.id)}
            >
              <Image
                source={{
                  uri:
                    post.profile?.avatar_url ||
                    `https://ui-avatars.com/api/?name=${encodeURIComponent(
                      post.profile?.full_name || 'User'
                    )}&background=EB4FA3&color=fff`,
                }}
                style={styles.avatar}
              />
            </TouchableOpacity>

            <View>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                }}
              >
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => handleOpenUserProfile(post.user_id || post.profile?.id)}
                >
                  <Text
                    style={[
                      styles.authorName,
                      { color: colors.text },
                    ]}
                  >
                    {post.profile?.full_name || 'Anonymous'}
                  </Text>
                </TouchableOpacity>

                {post.profile?.is_verified && (
                  <VerifiedBadge
                    isVerified={true}
                    badgeSize={14}
                    style={{ marginLeft: 6 }}
                  />
                )}
              </View>
            </View>
          </View>

          {post.caption ? (
            <Text
              style={[
                styles.caption,
                { color: colors.text },
              ]}
            >
              {post.caption}
            </Text>
          ) : null}

          {post.image_url ? (
            <Image
              source={{ uri: post.image_url }}
              style={styles.postImage}
              resizeMode="cover"
            />
          ) : null}
        </View>

        <View style={styles.commentsContainer}>
          <CommentsScreen
            postId={post.id}
            currentUserId={currentUser?.id}
            postOwnerId={post.user_id}
            navigation={navigation}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardContainer: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  postCard: {
    padding: 16,
    borderBottomWidth: 1,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 10,
  },
  authorName: {
    fontSize: 15,
    fontWeight: '700',
  },
  caption: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 8,
  },
  postImage: {
    width: '100%',
    height: 200,
    borderRadius: 8,
    marginTop: 6,
  },
  commentsContainer: {
    flex: 1,
  },
});