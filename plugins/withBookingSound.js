const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

function withBookingSound(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const projectRoot = config.modRequest.projectRoot;
      const source = path.join(
        projectRoot,
        'assets',
        'sounds',
        'booking_request.mp3'
      );
      const destinationDir = path.join(
        projectRoot,
        'android',
        'app',
        'src',
        'main',
        'res',
        'raw'
      );
      const destination = path.join(destinationDir, 'booking_request.mp3');

      if (!fs.existsSync(source)) {
        console.warn(`Warning: Sound file not found at ${source}`);
        return config;
      }

      fs.mkdirSync(destinationDir, { recursive: true });
      fs.copyFileSync(source, destination);
      return config;
    },
  ]);
}

module.exports = withBookingSound;