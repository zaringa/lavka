// Полотно в 480 × 200 пикселей. Для каждого киоска фон рисуется один раз.
// Поверх неба идут облака, затем декорации улицы, затем очередь.
(() => {
  const frames = new WeakMap();
  const W = 480, H = 200;
  const ink = '#2d3546', wine = '#733947', red = '#e84638', peach = '#ff8b55';
  const cream = '#fff3cc', sand = '#f8cb85', white = '#ffffe1', teal = '#237476';
  const letters = {
    Л: ['01111','01001','01001','01001','01001','01001','10001'],
    А: ['01110','10001','10001','11111','10001','10001','10001'],
    В: ['11110','10001','10001','11110','10001','10001','11110'],
    К: ['10001','10010','10100','11000','10100','10010','10001']
  };

  window.drawShop = (canvas, stage = 1, customerIndex = 0) => {
    if (frames.has(canvas)) cancelAnimationFrame(frames.get(canvas));
    canvas.width = W;
    canvas.height = H;
    canvas.style.imageRendering = 'pixelated';
    const street = document.createElement('canvas');
    street.width = W;
    street.height = H;
    let ctx = street.getContext('2d');
    let seed = 317;
    const rnd = n => {
      seed = (seed * 16807) % 2147483647;
      return Math.floor(seed / 2147483647 * n);
    };
    function box(x,y,w,h,c) {
      ctx.fillStyle = c;
      ctx.fillRect(Math.round(x),Math.round(y),w,h);
    }
    function line(x,y,X,Y,c) {
      const n = Math.max(1, Math.abs(X-x), Math.abs(Y-y));
      for (let i=0;i<=n;i++) box(x+(X-x)*i/n,y+(Y-y)*i/n,1,1,c);
    }
    function oval(x,y,w,h,c) {
      for (let i=-h;i<=h;i++) {
        const r = Math.round(w * Math.sqrt(1 - (i/h)**2));
        box(x-r,y+i,r*2+1,1,c);
      }
    }
    function spark(x,y,c=white) {
      box(x-2,y,5,1,c); box(x,y-3,1,7,c); box(x-1,y-1,3,3,c);
    }
    function sign(x,y,s) {
      const w=31*s+8, h=9*s+4;
      box(x+1,y+2,w,h+2,ink);
      box(x,y,w,h,wine); box(x+1,y+1,w-2,h-2,cream);
      box(x+2,y+2,w-4,h-4,red);
      box(x+2,y+2,w-4,2,peach);
      box(x+2,y+h-4,w-4,2,'#b33438');
      for (const [i,ch] of [...'ЛАВКА'].entries()) {
        letters[ch].forEach((row,j) => {
          [...row].forEach((px,k) => {
            if (px !== '1') return;
            const X=x+4+(1+i*6+k)*s,Y=y+2+(1+j)*s;
            box(X+1,Y+1,s,s,wine);
            box(X,Y,s,s,white);
          });
        });
      }
    }

    // Дома и кроны. Одинаковое начальное зерно удерживает ветки на месте.
    for (let x=-9;x<W;) {
      const y=48+rnd(37),w=20+rnd(35);
      box(x,y,w,65,'#94bdd0');
      box(x,y,w-7,65,'#c7e2e1');
      box(x-1,y-2,w+2,3,'#8bb5c5');
      box(x+6,y-5,7,4,'#add4da');
      for (let i=x+3;i<x+w-8;i+=7)
        for (let j=y+4;j<100;j+=8) {
          box(i,j,4,5,rnd(4) ? '#92bed0' : '#f1edcc');
          box(i,j,4,1,'#8cb5c6');
        }
      x+=w+2;
    }
    function leaves(x,y,r,near=false) {
      const colors = near
        ? ['#174947','#236455','#43864b','#7dbf4d','#bbdb50']
        : ['#3a785d','#4b9e64','#82c45c','#abd75f','#d4e984'];
      oval(x,y,r,r,colors[0]);
      for (let i=0;i<r*2;i++) {
        const a=Math.PI*2*(i/r), d=Math.sqrt(rnd(100)/100)*r;
        const X=x+Math.round(Math.cos(a)*d),Y=y+Math.round(Math.sin(a)*d);
        const n=Math.min(3,Math.max(0,1+Math.round((y-Y+x-X)/r)+rnd(2)));
        const b=2+rnd(Math.max(2,r>>2));
        oval(X,Y,b,b,colors[n]);
        box(X-2,Y-b,4,2,colors[n+1]);
        box(X-b,Y-1,3,2,colors[n+1]);
        box(X+3,Y-b-2,2,1,colors[n+1]);
      }
    }
    for (let x=-5;x<W;x+=22) leaves(x,98+rnd(8),14+rnd(13));
    function tree(x,y,r) {
      box(x-6,y,13,149-y,ink);
      box(x-4,y,7,149-y,'#774d44'); box(x-4,y,2,145-y,'#bc7851');
      for (let j=-2;j<=2;j++) {
        for (let k=0;k<4;k++) line(x+k,Math.min(113,y+45),x+j*18+k,y,ink);
        leaves(x+j*16,y+Math.abs(j)*10,r,true);
      }
      leaves(x-7,y-13,r,true);
    }
    tree(70,66,24); tree(421,50,32);
    tree(8,36,37); tree(482,27,38);
    box(0,119,W,30,'#275f54');
    for(let x=0;x<W;x+=13) leaves(x,114+rnd(5),10,true);
    for(let x=0;x<480;x+=13) {
      box(x,123,2,22,'#384856'); box(x,124,1,22,'#678181');
      box(x-1,121,4,3,ink);
    }
    box(0,125,480,3,ink); box(0,125,480,1,'#719597');
    box(0,139,480,2,ink);

    // Каменная мостовая и проезжая часть.
    box(0,145,W,35,'#d99376');
    for(let y=145;y<180;y+=7) {
      for(let x=(y%2)*-19;x<W;x+=38) {
        box(x,y,37,6,['#ffda98','#efba8c','#f8ce96','#fbcc90'][rnd(4)]);
        box(x,y,36,1,'#ffe4ab'); box(x+rnd(26),y+4,3,1,'#e7af83');
      }
    }
    box(0,180,W,20,'#657587'); box(0,185,W,3,'#414d63');
    for(let x=-6;x<W;x+=32) {
      box(x,179,31,6,'#aa8175'); box(x,179,31,2,'#ffedba');
      box(x+3,182,12,1,'#d19c7b');
    }
    for(let x=0;x<W;x+=60) box(x,195,35,3,'#f6d493');
    for(let i=0;i<85;i++) box(rnd(W),188+rnd(12),2+rnd(6),1,'#8192a0');
    for(const x of [4,458]) {
      for(let j=0;j<40;j++) box(x+rnd(90)-39,145+rnd(32),7+rnd(28),3,'#b2887e');
    }

    function lights(x,y,X,Y) {
      for (let i=0;i<=X-x;i++) {
        const f=i/(X-x);
        const top=y+(Y-y)*f+Math.sin(f*Math.PI)*12;
        box(x+i,top,1,1,ink);
        if(i%14===5) {
          box(x+i-1,top,3,4,ink);
          oval(x+i,top+5,2,2,'#ffaf44'); box(x+i-1,top+4,3,2,white);
        }
      }
    }
    lights(-10,15,141,47); lights(309,44,494,-6);

    function shelf(x,y,w,h) {
      box(x,y,w,h,ink); box(x+2,y+2,w-4,h-4,'#2a575a');
      for(let Y=y+14;Y<y+h;Y+=15) {
        let color;
        for(let X=x+4;X<x+w-5;X+=6) {
          if(!color||rnd(3)===0) color = [peach,'#8cb84c','#49bfc0','#e65249','#ffc646',cream][rnd(6)];
          const height=6+rnd(4);
          box(X,Y-height,5,height,color);
          box(X+1,Y-height-2,3,2,cream);
          box(X,Y-5,5,3,cream); box(X+1,Y-4,2,1,'#926355');
          box(X+4,Y-height,1,height,'#00012f33');
        }
        box(x+2,Y,w-4,2,'#d79a55'); box(x+2,Y+2,w-4,2,ink);
      }
    }
    function canopy(x,y,w,n) {
      box(x-1,y+15,w+2,13,'#3c203586');
      for (let i=0;i<n;i++) {
        const edge = (k,inset) => x+inset+Math.round(k*(w-2*inset)/n);
        const X=edge(i,0), size=edge(i+1,0)-X;
        const colors=i%2 ? [cream,sand,'#dea166',white] : [red,'#ca3138',wine,peach];
        for(let j=0;j<14;j++) {
          const inset=Math.round((14-j)*.64);
          const a=edge(i,inset), b=edge(i+1,inset);
          box(a,y+j,b-a,1,colors[0]);
          box(a,y+j,1,1,colors[3]);
        }
        box(X,y+14,size,5,colors[1]);
        box(X,y+14,size,1,colors[3]);
        box(X+1,y+19,size-2,2,colors[1]);box(X+2,y+21,size-4,1,colors[2]);
        box(X+size-1,y+15,1,5,colors[2]);
      }
    }
    function plant(x,y) {
      box(x-8,y-13,16,14,wine); box(x-7,y-13,12,13,'#e46a36');
      box(x-11,y-15,22,4,wine); box(x-10,y-14,17,2,peach);
      for(let i=0;i<36;i++) {
        const X=x+rnd(23)-11,Y=y-rnd(12)-15;
        line(x,y-14,X,Y,rnd(2)?'#4c863e':'#82ba38');
        if(i%3===0) { oval(X,Y,2,2,rnd(2)?'#ff7958':'#ffcd42');box(X-1,Y-1,2,2,cream); }
      }
    }
    if (stage>=3) {
      box(370,80,101,69,ink);
      box(372,82,97,63,sand);
      shelf(376,93,54,36); shelf(435,93,28,52);
      canopy(365,73,110,11); sign(400,58,1);
      plant(463,148);
    }

    function kiosk() {
      const L=stage>=2?67:123;
      box(L-9,144,347-L,9,'#a26c60'); box(L+5,151,324-L,5,'#bc866c');
      box(L,51,322-L,99,ink); box(L+2,52,318-L,94,cream);
      for(let x=L+3;x<319;x+=8) box(x,54,1,90,'#ebb776');
      box(L+2,144,318-L,5,wine);
      if(stage>=2) {
        shelf(74,72,44,70);
        box(75,76,42,65,'#50aaba50'); box(96,76,2,65,cream);
        box(115,70,7,76,teal);
        box(80,102,8,2,cream); box(104,102,8,2,cream);
        line(78,105,95,87,white); line(99,124,114,109,white);
        box(70,142,51,3,ink);
      }
      shelf(130,71,57,46); shelf(257,71,56,46);
      box(187,70,70,48,ink); box(190,74,64,41,'#265055');
      box(198,79,47,29,'#193b45');
      box(190,73,63,4,'#f4ac52'); box(193,76,57,2,cream);
      for(const x of [129,183,256,310]) {
        box(x,73,5,45,ink); box(x+1,73,3,45,teal);
        box(x+1,83,1,29,'#69beb1');
      }
      // Продавец в белом фартуке.
      oval(221,99,11,11,ink);
      box(212,90,17,15,'#ffaf72'); box(212,91,14,11,'#ffd098');
      box(215,95,2,3,ink); box(224,95,2,3,ink); box(219,101,4,1,wine);
      box(218,100,1,1,wine); box(223,100,1,1,wine);
      box(213,99,3,1,peach); box(225,99,3,1,peach);
      oval(220,88,9,5,red); box(209,89,23,3,wine); box(209,88,23,2,cream);
      box(219,84,3,3,cream);
      box(210,105,23,11,red); box(214,105,3,7,white); box(226,105,3,7,white);
      box(214,109,15,8,cream); box(209,111,5,6,'#ffc489');box(229,111,5,6,'#ffc489');
      box(123,115,199,8,wine);box(124,115,197,3,'#f8ac59'); box(124,116,197,1,cream);
      box(237,109,17,6,'#548083'); box(242,103,13,7,ink); box(244,104,9,4,'#8ee8be');
      box(190,123,63,20,teal);box(192,125,59,16,'#408f80');
      spark(209,132,sand); spark(234,132,sand);
      oval(221,131,5,5,red); box(221,126,1,3,wine);box(222,126,4,2,'#a2d545');box(218,129,2,2,white);
      box(L-7,47,337-L,9,wine);box(L-5,48,333-L,4,peach);
      box(L-5,48,333-L,2,cream);
      canopy(L-6,54,336-L,stage>=2?19:15);
      sign(stage>=2?132:171,15,3);
      for(const x of [L+8,306]) {
        box(x,42,4,5,ink); oval(x+1,41,4,4,'#ffac43'); oval(x+1,40,2,2,white);
      }
    }
    kiosk();
    function crate(x,y,color,shine) {
      box(x,y,32,15,wine);box(x+1,y,30,13,'#c97638');
      for(let i=0;i<10;i++) {
        const X=x+4+6*(i%5),Y=y+Math.floor(i/5)*5-3;
        oval(X,Y+1,3,3,wine);oval(X,Y,3,3,color);
        box(X-1,Y-2,2,2,shine);box(X+1,Y-4,3,2,'#497e3e');
      }
      box(x,y+5,32,2,sand); box(x+1,y+10,30,1,wine);
      box(x+10,y+6,12,6,cream);box(x+13,y+8,6,2,wine);
    }
    crate(117,136,red,'#ffab64'); crate(150,136,'#9bbd3e','#f7ec81');
    crate(262,136,'#ff952f','#ffe572');crate(295,136,'#86588d','#d8a1bf');
    plant(stage>=2 ? 60 : 112,151);
    if(stage>=2) plant(327,151);

    function bike(x,y) {
      box(x-11,y+10,52,3,'#a46e67');
      for (const X of [x,x+28]) {
        oval(X,y,11,11,ink);oval(X,y,9,9,cream);oval(X,y,8,8,'#f1bc85');
        for(let i=0;i<10;i++) line(X,y,X+Math.round(Math.cos(i*.63)*8),y+Math.round(Math.sin(i*.63)*8),'#b18078');
        box(X-1,y-1,3,3,ink);
      }
      for(const [a,b,c,d] of [[0,0,9,-11],[0,0,13,1],[13,1,9,-13],[13,1,24,-10],[9,-10,24,-10],[28,0,22,-18]]) {
        line(x+a,y+b,x+c,y+d,wine);line(x+a,y+b-1,x+c,y+d-1,red);
      }
      box(x+4,y-16,9,3,ink);box(x+19,y-19,7,2,ink);
      box(x+22,y-16,12,6,'#ad673e');box(x+22,y-15,12,2,sand);
      box(x+24,y-20,2,4,'#4a7a45');box(x+30,y-22,3,6,'#659346');
      oval(x+24,y-21,2,2,white);oval(x+29,y-22,2,2,red);
    }
    bike(stage>=2?19:56,148);

    // Персонажи смотрят в сторону прилавка.
    const outfits = [
      ['#fbb52c','#86433e','#374775'], ['#d64a45','#463341','#52556b'],
      ['#4c91a6','#bc633e','#674352'], ['#8caf44','#44353e','#3c5162'],
      ['#af6598','#753a35','#384457'], ['#e98246','#432f39','#397573']
    ];
    function shopper(x,y,id,bob) {
      const [coat,hair,pants]=outfits[id];
      oval(x+4,y,17,2,'#af7867');
      for(const dx of [-6,2]) {
        box(x+dx,y-14,5,13,ink);box(x+dx,y-14,4,11,pants);
        box(x+dx-2,y-3,7,3,ink);box(x+dx-2,y-2,6,1,cream);
      }
      y+=bob;
      box(x-8,y-28,16,16,ink);box(x-7,y-27,14,14,coat);
      box(x-7,y-27,3,10,'#ffffff44');
      box(x+4,y-23,3,8,'#622e4544');
      box(x-7,y-42,13,3,ink);box(x-9,y-40,17,12,ink);
      box(x-8,y-39,14,11,'#ffbf87');
      box(x-9,y-35,2,5,'#ffca89');box(x-6,y-35,2,3,ink);
      box(x-8,y-30,3,1,wine);box(x-4,y-32,3,1,peach);
      box(x-7,y-41,13,4,hair); box(x+1,y-39,6,11,hair);
      box(x-1,y-34,3,4,'#ffc086');
      if(id%2) {
        oval(x+7,y-33,4,6,hair);box(x+6,y-38,2,4,coat);
        box(x-6,y-40,8,1,'#ffcf8455');
      } else {
        oval(x-1,y-41,8,4,coat);box(x-13,y-41,19,2,ink);box(x-13,y-41,19,1,cream);
        box(x-3,y-44,4,2,white);
      }
      if (id%2===0) {
        box(x-9,y-14,11,12,wine);box(x-8,y-13,9,10,sand);
        box(x-6,y-14,1,11,cream); box(x-8,y-17,1,4,wine);
        box(x,y-18,1,5,wine);
      } else {
        box(x+4,y-25,8,13,ink);box(x+5,y-24,6,11,pants);
        box(x+5,y-20,6,1,peach);
        line(x-1,y-27,x+5,y-21,pants);
      }
      if (id===1||id===4) {
        box(x-9,y-36,6,5,ink);box(x-8,y-35,4,3,'#6a868b');
        box(x-3,y-36,5,1,ink);
      }
      box(x-2,y-24,5,8,ink);box(x-1,y-24,4,7,coat);
      box(x-3,y-18,5,4,'#ffbe84');
    }
    // Сонный кот на краю тротуара.
    oval(436,158,15,2,'#ad7664'); oval(435,154,10,5,'#ce622e');
    oval(434,154,8,4,'#ffae41'); box(422,148,11,9,peach);
    box(422,146,3,4,peach);box(430,146,3,4,peach);
    box(423,152,3,1,ink);box(429,152,3,1,ink);box(425,154,5,3,cream);
    for(const x of [-1,473]) {
      leaves(x,197,14,true); leaves(x+11,193,10,true);
    }

    ctx=canvas.getContext('2d');
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let last=-1000;
    function paint(now) {
      if(now-last>=125) {
        last=now;
        ['#55bdde','#71cdec','#8cdbef','#ace6e6','#cbefdb'].forEach((c,i)=>box(0,i*23,W,23,c));
        oval(355,28,17,17,'#ffdd89'); oval(355,28,14,14,'#fff0ad');
        for(const [x,y] of [[83,29],[136,46],[254,24],[355,47],[499,22]]) {
          const X=(x+Math.floor(now/650))%560-30;
          box(X,y,60,3,'#c3f1fa');box(X-6,y-2,64,3,white);
          oval(X+14,y-4,9,4,white); oval(X+26,y-7,11,7,white); oval(X+39,y-4,8,4,white);
        }
        ctx.drawImage(street,0,0);
        for(let i=0;i<2+(stage>1);i++) {
          shopper(290+i*37,165+4*i,(customerIndex+i*2+i%2)%6,Math.floor(now/550+i*.4)%2);
        }
        if(Math.floor(now/800)%3===0) spark(251,106);
      }
      if(!reduced && canvas.isConnected) frames.set(canvas,requestAnimationFrame(paint));
    }
    paint(0);
  };
})();
