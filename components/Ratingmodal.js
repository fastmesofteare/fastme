import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  TextInput,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';

// ================ RatingModal ================
// Shared rating modal. Only ever opened right after a booking is marked
// "completed" (see MyRequests.js) — this ties every rating to a real,
// finished booking instead of letting anyone rate anyone from a profile,
// which is how fake ratings used to slip in.
export default function RatingModal({
  visible,
  onClose,
  onSubmit,
  isSubmitting,
  currentRating,
  targetName,
}) {
  const [rating, setRating] = useState(currentRating?.rating || 0);
  const [comment, setComment] = useState(currentRating?.comment || '');
  const { colors } = useTheme();

  useEffect(() => {
    if (currentRating) {
      setRating(currentRating.rating);
      setComment(currentRating.comment || '');
    } else {
      setRating(0);
      setComment('');
    }
  }, [currentRating, visible]);

  const handleSubmit = () => {
    if (rating === 0) {
      Alert.alert('Error', 'Please select a rating');
      return;
    }
    onSubmit(rating, comment);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={[ratingStyles.overlay, { backgroundColor: colors.overlay }]}>
        <View style={[ratingStyles.container, { backgroundColor: colors.surface }]}>
          <View style={ratingStyles.header}>
            <Text style={[ratingStyles.title, { color: colors.textPrimary }]}>
              {currentRating ? 'Update Rating' : targetName ? `Rate ${targetName}` : 'Rate This User'}
            </Text>
            {!!onClose && (
              <TouchableOpacity onPress={onClose}>
                <Ionicons name="close" size={24} color={colors.textPrimary} />
              </TouchableOpacity>
            )}
          </View>

          <Text style={[ratingStyles.helperText, { color: colors.textSecondary }]}>
            Your booking is complete — let others know how it went.
          </Text>

          <View style={ratingStyles.starContainer}>
            <Text style={[ratingStyles.ratingLabel, { color: colors.textSecondary }]}>
              How would you rate {targetName || 'this user'}?
            </Text>
            <View style={ratingStyles.stars}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity
                  key={star}
                  onPress={() => setRating(star)}
                  style={ratingStyles.starWrapper}
                >
                  <Ionicons
                    name={star <= rating ? 'star' : 'star-outline'}
                    size={40}
                    color={star <= rating ? colors.primary : colors.borderLight}
                  />
                </TouchableOpacity>
              ))}
            </View>
            {rating > 0 && (
              <Text style={[ratingStyles.ratingValue, { color: colors.primary }]}>
                {rating} / 5 Stars
              </Text>
            )}
          </View>

          <View style={ratingStyles.commentSection}>
            <Text style={[ratingStyles.commentLabel, { color: colors.textSecondary }]}>Add a comment (optional)</Text>
            <TextInput
              style={[
                ratingStyles.commentInput,
                { backgroundColor: colors.surfaceSecondary, borderColor: colors.border, color: colors.text }
              ]}
              placeholder="Share your experience..."
              placeholderTextColor={colors.inputPlaceholder}
              value={comment}
              onChangeText={setComment}
              multiline
              maxLength={500}
            />
            <Text style={[ratingStyles.charCount, { color: colors.textMuted }]}>{comment.length}/500</Text>
          </View>

          <View style={ratingStyles.buttonRow}>
            {!!onClose && (
              <TouchableOpacity
                style={[ratingStyles.button, ratingStyles.cancelBtn, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}
                onPress={onClose}
                disabled={isSubmitting}
              >
                <Text style={[ratingStyles.cancelBtnText, { color: colors.textPrimary }]}>Skip</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[ratingStyles.button, ratingStyles.submitBtn, { backgroundColor: colors.primary }]}
              onPress={handleSubmit}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color={colors.textInverse} />
              ) : (
                <Text style={[ratingStyles.submitBtnText, { color: colors.textInverse }]}>
                  {currentRating ? 'Update' : 'Submit'} Rating
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const ratingStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  container: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '80%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  helperText: {
    fontSize: 13,
    marginBottom: 16,
  },
  starContainer: {
    alignItems: 'center',
    marginBottom: 24,
  },
  ratingLabel: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 12,
  },
  stars: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  starWrapper: {
    padding: 8,
  },
  ratingValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  commentSection: {
    marginBottom: 20,
  },
  commentLabel: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
  },
  commentInput: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    minHeight: 100,
    textAlignVertical: 'top',
    marginBottom: 8,
  },
  charCount: {
    fontSize: 12,
    textAlign: 'right',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  button: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  cancelBtn: {
    borderWidth: 1,
  },
  cancelBtnText: {
    fontWeight: '600',
    fontSize: 14,
  },
  submitBtn: {},
  submitBtnText: {
    fontWeight: '600',
    fontSize: 14,
  },
});