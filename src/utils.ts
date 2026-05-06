import dayjs from 'dayjs';

export function resolveFileName(template: string): string {
  const now = dayjs();
  return template
    .replace(/\$YYYY/g, now.format('YYYY'))
    .replace(/\$MM/g, now.format('MM'))
    .replace(/\$DD/g, now.format('DD'))
    .replace(/\$HH/g, now.format('HH'))
    .replace(/\$mm/g, now.format('mm'))
    .replace(/\$ss/g, now.format('ss'));
}
