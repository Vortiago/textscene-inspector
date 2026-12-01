import { decodeStyleBox } from '../../../../resources/styles/stylebox/decode';

export function drawnStyleBox(data: Record<string, string> = {}) {
  return decodeStyleBox('StyleBoxFlat', { bg_color: 'Color(1, 0, 0, 1)', ...data })!;
}
