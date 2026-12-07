/* Intro "logo con video adentro" de los bocetos 128BPM (artifact "Bocetos logo-video", 06/12/2026).
   Lo usan /1, /2 y /3: cada una pasa su propio render a LogoIntro(). */
window.VIDEO_SRCS=[{type:"video/mp4",url:"/intro/fiesta-720.mp4"},{type:"video/webm",url:"/intro/fiesta-720.webm"}];
/* Geometría vectorial del logo 128BPM, vectorizada desde propuesta/marca/*.png (potrace).
   L = letras recortadas en el bloque claro, R = letras sobre fondo oscuro, S = TRIPS y ®.
   origin = punto [x, y, radio] dentro de una letra hacia donde se hace el zoom. */
window.LOGOS={"h":{"W":1400,"H":286,"split":629,"block":[0,0,629,285],"L":"M627.4 223.0C626.8 222.4 590.4 221.9 529.5 221.7L432.5 221.4L426.1 219.2C405.1 211.8 391.1 188.8 394.7 167.4C395.7 161.6 400.8 149.5 404.2 144.8C405.3 143.3 405.2 142.5 403.7 140.3C398.3 131.9 394.0 118.8 394.0 111.0C394.0 105.0 396.4 95.9 399.8 89.0C403.4 81.7 413.2 72.0 420.4 68.6C432.2 63.0 431.5 63.0 533.0 63.0C604.5 63.0 626.9 62.7 627.8 61.8C628.7 60.9 629.0 64.5 629.0 78.1L629.0 95.5L534.2 95.2L439.5 95.0L435.1 97.2C428.6 100.5 426.5 103.9 426.5 111.0C426.5 117.8 428.5 121.2 434.6 124.7L438.5 127.0L533.8 126.7L629.0 126.5L629.0 142.5L629.0 158.5L533.2 158.5L437.5 158.5L433.7 160.9C423.8 167.0 423.6 180.2 433.4 187.4C436.1 189.5 437.0 189.5 531.2 189.8C601.1 190.0 626.6 189.7 627.6 188.9C628.8 187.9 629.0 190.6 629.0 205.9C629.0 215.8 628.9 224.0 628.7 224.0C628.5 224.0 628.0 223.6 627.4 223.0ZM96.1 220.6C95.3 219.6 95.0 202.5 95.0 158.5C95.0 114.1 94.8 97.4 93.9 96.4C93.0 95.3 89.5 95.0 79.1 95.0C69.8 95.0 65.0 94.6 64.2 93.8C62.5 92.1 62.5 65.9 64.2 64.2C65.9 62.5 124.1 62.5 125.8 64.2C127.5 65.9 127.5 219.1 125.8 220.8C124.0 222.6 97.6 222.5 96.1 220.6ZM150.0 220.5C148.0 218.1 149.2 168.1 151.4 161.1C156.0 146.8 167.5 134.7 181.5 129.4C186.2 127.7 191.0 127.5 257.5 127.0C326.6 126.5 328.6 126.4 332.0 124.5C336.7 121.7 339.4 116.8 339.4 111.0C339.4 104.7 336.5 100.1 331.0 97.2L326.6 95.0L238.9 95.0C170.0 95.0 151.0 94.7 150.2 93.8C148.9 92.1 148.9 65.9 150.2 64.3C151.0 63.3 170.0 63.0 238.9 63.0C334.1 63.0 333.8 63.0 345.7 68.6C358.0 74.5 368.7 89.3 371.3 104.4C374.0 120.6 366.1 139.0 351.9 149.5C340.7 157.8 344.6 157.4 264.5 158.0C195.8 158.5 193.4 158.6 190.1 160.5C183.9 164.2 182.5 167.0 182.2 177.6C181.9 184.0 182.2 187.5 183.0 188.5C184.1 189.8 196.6 190.0 276.9 190.0C347.7 190.0 369.9 190.3 370.8 191.2C372.5 192.9 372.5 219.1 370.8 220.8C369.9 221.7 344.0 222.0 260.4 222.0C165.6 222.0 151.1 221.8 150.0 220.5Z","R":"M652.5 221.0L630.5 220.5L630.2 206.6C630.0 197.3 630.3 192.3 631.1 191.4C632.1 190.2 647.3 190.0 726.2 190.0C829.8 190.0 822.8 190.4 828.8 183.6C832.8 179.1 833.7 174.5 831.5 169.4C829.5 164.5 827.4 162.3 822.8 159.9C819.2 158.1 815.3 158.0 724.5 158.0L629.9 158.0L630.2 142.8L630.5 127.5L726.0 127.0C798.9 126.6 822.0 126.2 823.6 125.3C827.0 123.3 830.8 118.3 832.1 114.1C833.1 110.9 832.9 109.6 831.2 105.8C830.1 103.3 827.6 100.0 825.4 98.4L821.7 95.5L725.8 95.2L629.9 95.0L630.2 79.7L630.5 64.5L727.0 64.2C822.3 64.0 823.6 64.0 830.5 66.1C834.4 67.2 839.3 69.3 841.5 70.7C847.1 74.3 855.4 83.0 857.8 87.6C865.7 103.0 864.9 124.0 856.0 137.1C854.4 139.5 853.0 141.9 853.0 142.4C853.0 142.9 854.3 145.4 855.9 147.9C865.5 163.0 865.7 185.3 856.5 200.0C853.4 204.8 844.2 213.4 839.4 215.8C829.3 220.9 828.5 221.0 748.8 221.3C708.0 221.4 664.6 221.3 652.5 221.0ZM1136.5 221.1L1132.5 220.5L1132.2 152.2C1132.0 87.5 1132.1 83.6 1133.8 79.7C1139.9 66.1 1155.3 60.2 1168.7 66.4C1174.8 69.3 1179.4 74.8 1189.1 90.7C1197.3 104.1 1214.3 131.5 1222.0 143.5C1225.2 148.4 1232.1 159.5 1237.3 168.0C1249.1 187.1 1249.2 187.2 1251.0 186.5C1251.8 186.2 1255.5 180.9 1259.2 174.7C1262.9 168.5 1268.8 159.1 1272.2 153.7C1275.7 148.4 1280.1 141.5 1282.0 138.4C1283.9 135.3 1291.0 123.9 1297.7 113.1C1304.4 102.3 1312.3 89.7 1315.1 85.0C1323.1 72.0 1324.7 70.3 1331.6 66.9C1337.4 64.0 1338.7 63.8 1344.8 64.2C1354.9 64.9 1361.9 69.2 1366.3 77.5C1368.5 81.5 1368.5 81.7 1368.5 151.0L1368.5 220.5L1353.5 220.5L1338.5 220.5L1338.0 166.6C1337.7 131.5 1337.1 112.5 1336.5 112.3C1335.9 112.1 1333.9 114.6 1332.1 117.7C1330.2 120.9 1326.3 127.1 1323.5 131.5C1320.7 135.9 1313.7 147.0 1307.9 156.2C1302.2 165.5 1295.0 177.0 1292.0 181.8C1289.0 186.7 1283.7 195.2 1280.2 200.8C1269.3 218.2 1264.0 221.6 1248.1 220.8C1232.3 220.1 1231.2 218.9 1201.5 170.5C1198.5 165.6 1193.4 157.3 1190.3 152.3C1187.1 147.2 1182.1 139.1 1179.1 134.3C1169.6 119.0 1164.8 112.0 1163.9 112.0C1163.4 112.0 1163.0 134.0 1163.0 165.4C1163.0 206.9 1162.7 219.0 1161.8 219.7C1160.2 220.9 1142.0 221.9 1136.5 221.1ZM888.2 219.8C886.5 218.1 886.5 66.9 888.2 65.2C889.1 64.3 910.7 64.0 979.1 64.0C1065.4 64.0 1069.0 64.1 1075.1 66.0C1087.6 69.8 1097.7 78.5 1103.6 90.5C1108.7 100.9 1110.3 117.1 1108.0 133.3C1105.9 147.4 1095.6 162.1 1083.2 168.4C1072.1 174.0 1072.8 174.0 993.5 174.0C938.0 174.0 920.1 174.3 919.2 175.2C918.3 176.1 918.0 182.6 918.0 198.1C918.0 217.0 917.8 219.9 916.4 220.4C913.4 221.6 889.5 221.1 888.2 219.8ZM1068.4 140.7C1075.8 136.5 1076.5 134.7 1076.5 119.0C1076.5 103.6 1075.9 102.0 1069.0 97.2L1065.7 95.0L992.1 95.2L918.5 95.5L918.2 117.4C918.0 136.7 918.2 139.5 919.6 141.1C921.2 142.9 924.5 143.0 992.9 143.0L1064.5 143.0L1068.4 140.7Z","S":"M1347.4 282.6C1344.0 279.2 1343.6 277.0 1346.5 277.0C1347.3 277.0 1348.4 277.8 1348.9 278.9C1349.5 279.9 1351.3 281.3 1352.9 282.0C1356.6 283.5 1362.5 281.9 1364.0 278.9C1365.8 275.5 1363.6 273.2 1356.2 271.1C1345.2 267.8 1342.4 263.0 1347.9 256.8C1350.4 254.0 1351.4 253.6 1355.7 253.6C1361.1 253.6 1365.2 255.6 1367.0 259.0C1368.9 262.6 1365.4 262.6 1362.1 259.1C1358.3 255.1 1354.0 254.9 1351.1 258.6C1349.9 260.1 1349.0 261.7 1349.0 262.1C1349.0 264.3 1353.1 266.8 1357.7 267.4C1364.9 268.3 1368.0 271.0 1368.0 276.4C1368.0 282.5 1364.8 285.2 1357.0 285.8C1351.2 286.2 1350.9 286.1 1347.4 282.6ZM837.2 283.8C835.3 281.9 835.6 256.6 837.5 255.0C838.5 254.2 841.9 253.9 848.1 254.1C856.2 254.5 857.4 254.8 859.1 256.9C861.4 259.7 861.5 263.8 859.4 266.8C858.2 268.6 858.0 269.7 858.8 271.8C860.5 276.1 861.1 283.8 859.9 284.6C858.4 285.5 857.0 283.2 857.0 279.8C857.0 278.4 856.7 276.4 856.4 275.5C854.9 271.8 844.9 269.5 842.2 272.2C841.5 272.9 841.0 275.5 841.0 278.1C841.0 283.2 839.2 285.8 837.2 283.8ZM672.7 283.4C672.3 283.0 672.0 277.4 672.0 271.0C672.0 258.1 671.7 257.4 666.0 256.8C664.1 256.6 662.6 256.1 662.7 255.5C662.9 254.9 667.9 254.4 674.6 254.2C683.7 254.0 686.1 254.2 685.8 255.2C685.5 255.9 683.7 256.6 681.7 256.8C679.8 257.0 677.7 257.7 677.1 258.4C676.5 259.1 675.9 265.0 675.8 271.5C675.5 282.5 674.8 285.4 672.7 283.4ZM1014.5 282.8C1014.2 282.0 1014.1 275.6 1014.2 268.5C1014.5 257.0 1014.7 255.5 1016.3 255.2C1017.9 254.9 1018.0 255.9 1017.8 269.1C1017.6 279.4 1017.2 283.5 1016.3 283.8C1015.6 284.0 1014.8 283.5 1014.5 282.8ZM1171.5 282.8C1171.2 282.0 1171.1 275.3 1171.2 267.9L1171.5 254.5L1180.8 254.5C1189.5 254.5 1190.3 254.7 1192.1 256.9C1194.2 259.4 1194.6 265.0 1193.0 268.0C1191.8 270.2 1186.3 272.0 1180.9 272.0C1176.4 272.0 1175.2 273.3 1174.8 278.9C1174.5 283.3 1172.5 285.5 1171.5 282.8ZM855.2 266.3C859.6 262.3 855.6 257.0 848.2 257.0C845.6 257.0 842.9 257.5 842.2 258.2C840.9 259.5 840.5 266.2 841.7 267.3C843.1 268.8 853.3 268.0 855.2 266.3ZM1188.4 266.4C1190.5 264.4 1190.4 261.1 1188.3 258.8C1186.4 256.7 1178.1 256.3 1176.2 258.2C1174.9 259.5 1174.5 266.2 1175.7 267.3C1177.0 268.7 1186.8 268.0 1188.4 266.4ZM1390.0 61.2C1390.0 60.7 1391.1 59.8 1392.5 59.2C1393.9 58.6 1395.8 56.5 1396.7 54.5C1397.6 52.6 1398.7 51.0 1399.2 51.0C1402.0 51.0 1397.2 58.3 1392.9 60.5C1391.3 61.4 1390.0 61.7 1390.0 61.2ZM1375.4 59.2C1373.2 57.5 1370.0 52.0 1370.0 50.0C1370.0 47.8 1371.8 49.2 1372.3 51.8C1372.6 53.4 1374.3 56.1 1376.1 57.8C1379.6 61.2 1379.0 62.2 1375.4 59.2ZM1380.4 48.6C1380.0 47.6 1380.2 46.4 1380.8 45.8C1381.6 45.0 1382.1 45.1 1382.6 46.4C1383.0 47.4 1382.8 48.6 1382.2 49.2C1381.4 50.0 1380.9 49.9 1380.4 48.6ZM1385.6 49.1C1385.3 48.6 1386.2 47.5 1387.6 46.5C1389.6 45.2 1390.0 44.3 1389.6 42.4C1388.9 39.7 1390.4 39.1 1391.4 41.7C1391.8 42.6 1391.3 44.9 1390.3 46.7C1388.6 49.9 1386.7 50.9 1385.6 49.1ZM1370.6 44.1C1370.2 43.5 1370.5 41.8 1371.4 40.5C1373.3 37.7 1378.1 33.0 1379.2 33.0C1380.8 33.0 1379.9 34.7 1377.7 35.9C1376.4 36.6 1374.4 39.0 1373.3 41.3C1372.0 44.0 1371.1 44.9 1370.6 44.1ZM1394.7 37.8C1393.2 36.1 1392.1 34.5 1392.4 34.3C1393.1 33.6 1398.3 38.6 1397.9 39.7C1397.7 40.3 1396.3 39.4 1394.7 37.8Z","origin":[700,142.5,15.5]},"i":{"W":804,"H":361,"split":470,"block":[0,0,470,361],"L":"M197.0 292.9C171.4 290.3 148.1 271.6 140.0 247.2C133.3 226.8 136.4 205.6 148.9 187.1C151.2 183.8 153.0 180.8 153.0 180.4C153.0 180.1 151.5 177.7 149.6 175.1C137.0 157.8 133.3 135.8 139.7 115.5C142.9 105.1 148.1 96.8 157.0 88.0C166.8 78.2 175.5 73.1 187.6 70.0C195.1 68.1 198.9 68.0 332.7 68.0L470.0 68.0L470.0 90.5L470.0 113.0L334.2 113.2L198.5 113.5L194.4 115.7C185.8 120.3 181.4 128.1 182.2 137.6C182.9 145.3 187.1 151.6 193.9 155.2L199.3 158.0L334.6 157.8L470.0 157.5L470.0 180.2L470.0 203.0L334.2 203.2L198.5 203.5L194.5 205.7C182.7 212.0 178.7 224.5 184.8 236.1C186.8 240.0 188.9 242.3 192.5 244.5L197.3 247.5L333.7 247.5L470.0 247.5L470.0 270.5L470.0 293.5L337.2 293.6C264.2 293.7 201.1 293.4 197.0 292.9Z","R":"M471.4 291.7C471.2 291.0 471.1 281.0 471.2 269.5L471.5 248.5L607.5 248.0C758.5 247.4 745.8 248.1 752.6 240.8C757.2 236.0 759.0 231.8 759.0 226.0C759.0 216.6 754.4 209.6 745.5 205.4L740.5 203.0L605.8 203.0L471.0 203.0L471.0 182.2C471.0 170.8 471.5 160.8 472.0 160.0C472.8 158.7 488.9 158.5 606.7 158.5C753.1 158.5 742.8 158.9 751.1 152.9C755.4 149.9 759.0 142.2 759.0 136.0C759.0 126.6 754.4 119.6 745.5 115.4L740.5 113.0L605.8 113.0L471.0 113.0L471.0 90.5L471.0 68.0L610.2 68.2L749.5 68.5L757.5 71.3C768.6 75.2 778.7 81.8 786.3 90.0C807.9 113.4 810.1 149.5 791.4 175.1C789.5 177.7 788.0 180.1 788.0 180.4C788.0 180.7 789.7 183.6 791.9 186.8C800.6 199.6 804.0 210.6 804.0 225.9C804.0 237.1 802.3 244.6 797.6 254.5C788.8 273.1 773.5 285.7 753.4 291.0C745.8 293.0 743.4 293.0 608.8 293.0C498.8 293.0 471.8 292.8 471.4 291.7Z","S":"M470.2 352.0C470.2 350.1 470.4 349.3 470.7 350.2C470.9 351.2 470.9 352.8 470.7 353.8C470.4 354.7 470.2 353.9 470.2 352.0ZM470.4 326.5C470.4 321.0 470.5 318.9 470.7 321.8C470.9 324.7 470.9 329.2 470.7 331.8C470.5 334.4 470.4 332.0 470.4 326.5ZM470.3 303.0C470.3 298.3 470.5 296.4 470.7 298.8C470.9 301.1 470.9 304.9 470.7 307.2C470.5 309.6 470.3 307.7 470.3 303.0ZM470.3 228.5C470.3 225.2 470.5 224.0 470.7 225.8C470.9 227.6 470.9 230.3 470.7 231.8C470.5 233.3 470.3 231.8 470.3 228.5ZM470.3 207.5C470.3 204.8 470.5 203.7 470.7 205.3C470.9 206.8 470.9 209.0 470.7 210.3C470.5 211.5 470.3 210.2 470.3 207.5ZM470.4 143.0C470.4 135.6 470.5 132.5 470.7 136.2C470.9 140.0 470.9 146.0 470.7 149.8C470.5 153.5 470.4 150.4 470.4 143.0ZM470.2 116.0C470.2 114.1 470.4 113.3 470.7 114.2C470.9 115.2 470.9 116.8 470.7 117.8C470.4 118.7 470.2 117.9 470.2 116.0ZM470.2 65.0C470.2 63.1 470.4 62.3 470.7 63.2C470.9 64.2 470.9 65.8 470.7 66.8C470.4 67.7 470.2 66.9 470.2 65.0ZM470.3 32.5C470.3 28.6 470.5 27.2 470.7 29.3C470.9 31.3 470.9 34.5 470.7 36.3C470.5 38.0 470.3 36.4 470.3 32.5Z","origin":[560,180.5,22.5]}};

/* assets/intro.js
   Motor común del intro "logo con video adentro" para los bocetos A, B y C.
   - Dibuja el logo 128BPM como una capa vectorial opaca con las letras caladas:
     el video (detrás, a pantalla completa) solo se ve por los huecos de las letras.
   - Calcula el progreso del scroll del intro (0 → 1) y se lo pasa al render de cada boceto.
   - Elige el logo horizontal en pantallas apaisadas y el isotipo (8|B) en celulares verticales.
   - Respeta prefers-reduced-motion (sin zoom; el video sigue con botón de pausa) y Save-Data (sin autoplay).
   - Botón para pausar el video (WCAG 2.2.2) y pausa automática fuera de pantalla. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const BIG = 40000; // los rectángulos oscuros se extienden mucho más allá del logo

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const seg = (p, a, b) => clamp((p - a) / (b - a));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = {
    inOut: t => (t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
    out: t => 1 - Math.pow(1 - t, 3),
    in: t => t * t * t
  };

  function el(tag, attrs) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  function buildSvg(g) {
    const [bx0, by0, , by1] = g.block;
    const s = g.split;
    const svg = el('svg', { viewBox: `0 0 ${g.W} ${g.H}`, role: 'img', 'aria-label': '128BPM Trips', class: 'logo', overflow: 'visible' });
    const z = el('g', { class: 'z' });
    const left = el('g', { class: 'half l' });
    const right = el('g', { class: 'half r' });
    // Mitad izquierda: oscuro alrededor + bloque claro con las letras caladas.
    // El oscuro se solapa 3 unidades con la mitad derecha (arriba y abajo del bloque) para que no se filtre una línea de video en la costura.
    left.appendChild(el('path', { class: 'dk', 'fill-rule': 'evenodd', d: `M${-BIG} ${-BIG}H${s}V${BIG}H${-BIG}Z M${bx0} ${by0}H${s}V${by1}H${bx0}Z M${s} ${-BIG}H${s + 3}V${by0}H${s}Z M${s} ${by1}H${s + 3}V${BIG}H${s}Z` }));
    left.appendChild(el('path', { class: 'blk', 'fill-rule': 'evenodd', d: `M${bx0} ${by0}H${s}V${by1}H${bx0}Z ${g.L}` }));
    // Mitad derecha: oscuro con las letras caladas + TRIPS y ® en claro
    right.appendChild(el('path', { class: 'dk', 'fill-rule': 'evenodd', d: `M${s} ${-BIG}H${BIG}V${BIG}H${s}Z ${g.R}` }));
    if (g.S) right.appendChild(el('path', { class: 'sm', d: g.S }));
    z.append(left, right);
    svg.appendChild(z);
    return { svg, z, left, right };
  }

  window.LogoIntro = function (opts) {
    const root = opts.root;
    const stage = root.querySelector('.lv-stage');
    const wrap = root.querySelector('.logo-wrap');
    const video = root.querySelector('video');
    const btn = root.querySelector('.vbtn');
    const mqReduce = matchMedia('(prefers-reduced-motion: reduce)');
    const saveData = !!(navigator.connection && navigator.connection.saveData);
    let reduce = mqReduce.matches;
    let userPaused = false, inView = true, ticking = false;
    const ctx = { root, stage, video, clamp, seg, lerp, ease };

    function layout() {
      const vw = stage.clientWidth, vh = stage.clientHeight;
      const key = vw / vh < .9 ? 'i' : 'h';
      if (key !== ctx.key) {
        ctx.key = key;
        ctx.g = window.LOGOS[key];
        const parts = buildSvg(ctx.g);
        wrap.querySelector('svg.logo')?.remove();
        wrap.prepend(parts.svg);
        Object.assign(ctx, parts);
        root.dataset.logo = key;
      }
      const g = ctx.g;
      // Ancho del logo en pantalla: grande pero sin pasarse de alto
      const maxW = key === 'h' ? Math.min(vw * .88, 1120) : Math.min(vw * .84, 470);
      const w = Math.min(maxW, vh * .62 * g.W / g.H);
      ctx.svg.style.width = w + 'px';
      Object.assign(ctx, { vw, vh, k: w / g.W });
      // Escala con la que la barra de la letra cubre toda la pantalla
      const [, , r] = g.origin;
      ctx.fill = Math.hypot(vw, vh) / (2 * r * ctx.k) * 1.08;
      update();
    }

    // Helpers para los renders de cada boceto
    ctx.zoom = function (scale, ox, oy) {
      const g = ctx.g;
      const x = ox ?? g.W / 2, y = oy ?? g.H / 2;
      ctx.z.setAttribute('transform', `translate(${x} ${y}) scale(${scale}) translate(${-x} ${-y})`);
    };
    ctx.split = function (dxUnits) {
      ctx.left.setAttribute('transform', `translate(${-dxUnits} 0)`);
      ctx.right.setAttribute('transform', `translate(${dxUnits} 0)`);
    };
    ctx.style = (node, props) => { for (const k in props) node.style.setProperty(k, props[k]); };

    function progress() {
      const r = root.getBoundingClientRect();
      const run = root.offsetHeight - stage.clientHeight;
      return run > 0 ? clamp(-r.top / run) : 0;
    }

    function update() {
      ticking = false;
      if (!ctx.z) return;
      if (reduce) { opts.render(0, ctx, true); return; }
      opts.render(progress(), ctx, false);
    }
    function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(update); } }

    // Video: se prueba MP4 y después WebM (window.VIDEO_SRCS); las copias embebidas solo se usan si existen.
    // Si nada funciona, se avisa en pantalla con el motivo (para diagnosticar) y queda el poster.
    const status = root.querySelector('.vstatus');
    const say = (t) => { if (status) { status.textContent = t; status.hidden = !t; } };
    if (window.VIDEO_SRCS && window.VIDEO_SRCS.length) {
      const cands = [];
      // 1º el archivo de video al lado de la página (lo que permiten los visores con CSP estricta), después las copias embebidas
      for (const v of window.VIDEO_SRCS) if (v.url && video.canPlayType(v.type)) cands.push(() => v.url);
      for (const v of window.VIDEO_SRCS) {
        if (!v.b64 || !video.canPlayType(v.type)) continue;
        cands.push(() => {
          const bin = atob(v.b64), bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return URL.createObjectURL(new Blob([bytes], { type: v.type }));
        });
        cands.push(() => `data:${v.type};base64,${v.b64}`);
      }
      let i = 0;
      const next = () => {
        if (i >= cands.length) { say('El video no pudo cargarse en este navegador' + (video.error ? ` (error ${video.error.code})` : '') + '.'); return; }
        try { video.src = cands[i++](); video.load(); syncVideo(); } catch (e) { next(); }
      };
      video.addEventListener('error', next);
      if (!cands.length) say('Este navegador no reproduce MP4 ni WebM.');
      queueMicrotask(next);
    }
    video.muted = true; video.defaultMuted = true; video.playsInline = true;
    video.setAttribute('muted', ''); video.setAttribute('playsinline', '');

    function setPlaying(play) {
      if (!play) { video.pause(); return; }
      const pr = video.play();
      // Si el navegador bloquea el autoplay (ahorro de batería, políticas), el botón queda en "Reproducir"
      // y arranca con el primer toque o tecla.
      if (pr && pr.catch) pr.catch((e) => { if (e && e.name === 'NotAllowedError') { blocked = true; userPaused = true; setBtn(); say('Tocá “Reproducir video” para verlo.'); } });
    }
    let blocked = false;
    const unlock = () => { if (blocked) { blocked = false; userPaused = false; setBtn(); say(''); syncVideo(); } };
    addEventListener('pointerdown', unlock, { passive: true });
    addEventListener('keydown', unlock);
    function syncVideo() { setPlaying(!userPaused && inView && !document.hidden); }
    function setBtn() {
      btn.setAttribute('aria-pressed', String(userPaused));
      btn.querySelector('span').textContent = userPaused ? 'Reproducir video' : 'Pausar video';
      btn.dataset.state = userPaused ? 'paused' : 'playing';
    }

    function applyReduce() {
      document.documentElement.classList.toggle('rm', reduce);
      userPaused = saveData;
      setBtn(); syncVideo(); layout();
    }

    btn.addEventListener('click', () => { blocked = false; userPaused = !userPaused; setBtn(); say(''); syncVideo(); });
    new IntersectionObserver(es => { inView = es[0].isIntersecting; syncVideo(); }).observe(stage);
    document.addEventListener('visibilitychange', syncVideo);
    mqReduce.addEventListener('change', e => { reduce = e.matches; applyReduce(); });
    const ro = new ResizeObserver(layout);
    ro.observe(stage);
    addEventListener('scroll', onScroll, { passive: true });

    applyReduce();
    return ctx;
  };
})();
