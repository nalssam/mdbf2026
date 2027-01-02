// 언덕을 걸어 다니며 블록을 파는 예제. voxel-mesh.js와 voxel-world.js를 먼저 불러와야 한다.
window.VoxelGames['voxel-dig'] = function (g) {
  const { scene, camera } = g;
  scene.background = new THREE.Color(0xbcebf1);
  scene.add(new THREE.HemisphereLight(0xfff9df, 0x739abb, 1.1));
  const sun = new THREE.DirectionalLight(0xfff2cf, 0.9);
  sun.position.set(6, 12, 4);
  scene.add(sun);

  const top = (x, z) => Math.floor(9 + 3 * Math.sin(x / 6) + 2 * Math.cos(z / 5));
  const trunk = (x, z) => Math.abs(x) % 12 === 6 && Math.abs(z) % 12 === 4;
  const world = new VoxelWorld({
    chunk: 16, height: 32,
    generate(x, y, z) {
      const h = top(x, z);
      if (y < h) return y === h - 1 ? 0x92c57b : y > h - 4 ? 0xb98b5e : 0x9aa3ad;
      const cx = Math.round((x - 6) / 12) * 12 + 6, cz = Math.round((z - 4) / 12) * 12 + 4;
      const ground = top(cx, cz);
      if (x === cx && z === cz && y < ground + 5) return 0x8a5a3b;
      return y >= ground + 4 && y < ground + 7 && Math.abs(x - cx) < 3 && Math.abs(z - cz) < 3 ? 0x5fae6a : 0;
    },
  });
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const meshes = new Map();

  function drop(id) {
    const mesh = meshes.get(id);
    if (!mesh) return;
    scene.remove(mesh);
    mesh.geometry.dispose();
    meshes.delete(id);
  }
  function redraw(budget) {
    for (const job of world.takeDirty(budget)) {
      drop(job.id);
      const data = VoxelMesh.mesh(job.size, job.get);
      if (!data.triangles) continue;
      const mesh = new THREE.Mesh(VoxelMesh.toGeometry(THREE, data), material);
      mesh.position.set(...job.origin);
      scene.add(mesh);
      meshes.set(job.id, mesh);
    }
  }

  const player = new THREE.Group();
  g.box(player, 0x254e70, 0, 0.45, 0, 0.7, 0.9, 0.5);
  g.box(player, 0xf8bf5d, 0, 1.3, 0, 0.8, 0.8, 0.8);
  g.box(player, 0x274057, -0.18, 1.35, 0.41, 0.1, 0.14, 0.04);
  g.box(player, 0x274057, 0.18, 1.35, 0.41, 0.1, 0.14, 0.04);
  scene.add(player);

  // 시작할 때 주변을 한꺼번에 읽어 두고, 걷는 동안에는 프레임마다 조금씩 읽는다.
  world.update(0, 0, { radius: 2, budget: Infinity });
  redraw(Infinity);
  let position = [0.5, top(0, 0) + 0.01, 0.5], fall = 0, dug = 0, shake = 0;
  const falling = [];

  function dig(cell) {
    const { removed, pieces } = world.blast(cell.map((v) => v + 0.5), 1.2);
    if (!removed.length) return;
    dug += removed.length;
    shake = 0.18;
    g.sfx('coin');
    g.stats(['캔 블록 ' + dug]);
    for (const piece of pieces) {
      const low = ['x', 'y', 'z'].map((k) => Math.min(...piece.map((c) => c[k])));
      const size = ['x', 'y', 'z'].map((k, i) => Math.max(...piece.map((c) => c[k])) - low[i] + 1);
      const cells = new Map(piece.map((c) => [[c.x - low[0], c.y - low[1], c.z - low[2]].join(), c.color]));
      const mesh = new THREE.Mesh(VoxelMesh.toGeometry(THREE, VoxelMesh.mesh(size, (x, y, z) => cells.get([x, y, z].join()) ?? 0)), material);
      mesh.position.set(...low);
      scene.add(mesh);
      falling.push({ mesh, speed: 0, life: 1.2 });
    }
  }

  g.controls({ stick: true, buttons: [['Space', '점프'], ['KeyF', '파기']] });
  g.tip('방향키로 걷고, 스페이스로 뛰고, F나 화면을 눌러 블록을 파요.');
  g.stats(['캔 블록 0']);

  const ray = new THREE.Raycaster();
  return {
    world,
    tap(x, y) {
      ray.setFromCamera({ x, y }, camera);
      const hit = world.raycast(ray.ray.origin.toArray(), ray.ray.direction.toArray(), 60);
      if (hit) dig(hit.cell);
    },
    update(dt) {
      const { x, y } = g.axes();
      if (x || y) player.rotation.y = Math.atan2(x, -y);
      fall = Math.max(fall - 24 * dt, -30);
      const moved = world.move(position, [x * 5 * dt, fall * dt, -y * 5 * dt], [0.7, 1.7]);
      position = moved.position;
      if (moved.hit[1]) fall = 0;
      // 벽에 닿으면 저절로 뛰어, 한 칸 턱을 버튼 없이 오른다.
      if (moved.grounded && (g.press('Space') || moved.hit[0] || moved.hit[2])) fall = 9;
      if (g.press('KeyF')) {
        const facing = [Math.sin(player.rotation.y), Math.cos(player.rotation.y)];
        dig([position[0] + facing[0], position[1] - 0.5, position[2] + facing[1]].map(Math.floor));
      }

      const { dropped } = world.update(position[0], position[2], { radius: 2, budget: 1 });
      dropped.forEach(drop);
      redraw(2);

      for (let i = falling.length - 1; i >= 0; i--) {
        const piece = falling[i];
        piece.speed += 24 * dt;
        piece.mesh.position.y -= piece.speed * dt;
        if ((piece.life -= dt) > 0) continue;
        scene.remove(piece.mesh);
        piece.mesh.geometry.dispose();
        falling.splice(i, 1);
      }

      player.position.set(...position);
      shake = Math.max(0, shake - dt);
      const jolt = shake * 0.8;
      camera.position.set(position[0] + jolt * (Math.random() - 0.5), position[1] + 9, position[2] + 11 + jolt * (Math.random() - 0.5));
      camera.lookAt(position[0], position[1] + 1, position[2]);
    },
  };
};
