// File: components/FormattedText.js
import React, { useState } from 'react';
import { Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import Hyperlink from 'react-native-hyperlink';
import * as WebBrowser from 'expo-web-browser';

const PINK_COLOR = '#EB4FA3';

export default function FormattedText({
  text = '',
  limit = 150,
  textStyle = {},
  linkStyle = {},
  hashtagStyle = {},
  onHashtagPress,
}) {
  const [isExpanded, setIsExpanded] = useState(false);

  if (!text) return null;

  // Open detected URLs in an in-app browser
  const handleUrlPress = async (url) => {
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch (error) {
      Alert.alert('Error', 'Unable to open link');
    }
  };

  const isLongText = text.length > limit;
  const displayedText = isExpanded || !isLongText ? text : `${text.slice(0, limit)}... `;

  // Render text with clickable #hashtags
  const renderHashtagsAndText = (content) => {
    const parts = content.split(/(#\w+)/g);
    return parts.map((part, index) => {
      if (part.startsWith('#')) {
        return (
          <Text
            key={index}
            style={[defaultStyles.hashtag, hashtagStyle]}
            onPress={() => onHashtagPress?.(part)}
          >
            {part}
          </Text>
        );
      }
      return <Text key={index}>{part}</Text>;
    });
  };

  return (
    <Text style={[defaultStyles.baseText, textStyle]}>
      <Hyperlink
        linkDefault={false}
        linkStyle={[defaultStyles.link, linkStyle]}
        onPress={handleUrlPress}
      >
        {renderHashtagsAndText(displayedText)}
      </Hyperlink>

      {isLongText && (
        <Text
          style={defaultStyles.readMoreText}
          onPress={() => setIsExpanded(!isExpanded)}
        >
          {isExpanded ? ' Read less' : ' Read more'}
        </Text>
      )}
    </Text>
  );
}

const defaultStyles = StyleSheet.create({
  baseText: {
    fontSize: 15,
    color: '#1F2937',
    lineHeight: 22,
    fontWeight: '500',
  },
  link: {
    color: '#2563EB',
    textDecorationLine: 'underline',
    fontWeight: '600',
  },
  hashtag: {
    color: PINK_COLOR,
    fontWeight: '700',
  },
  readMoreText: {
    color: PINK_COLOR,
    fontWeight: '700',
    fontSize: 14,
  },
});