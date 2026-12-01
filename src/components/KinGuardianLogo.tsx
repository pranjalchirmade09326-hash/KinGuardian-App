import React from 'react';
import { Image, type ImageStyle, type StyleProp } from 'react-native';

interface KinGuardianLogoProps {
  size?: number;
  borderRadius?: number;
  style?: StyleProp<ImageStyle>;
}

const LOGO_SOURCE = require('../../assets/logo.png');

export const KinGuardianLogo: React.FC<KinGuardianLogoProps> = ({
  size = 36,
  borderRadius,
  style
}) => {
  const radius = borderRadius ?? Math.round(size * 0.26);
  return (
    <Image
      source={LOGO_SOURCE}
      resizeMode="cover"
      style={[
        {
          width: size,
          height: size,
          borderRadius: radius
        },
        style
      ]}
    />
  );
};
