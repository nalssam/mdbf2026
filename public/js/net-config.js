// BlockQuest 실시간 네트워킹 설정
// 서버 없이(정적 호스팅) 학생들이 같은 학급 코드로 동시에 한 월드에 접속할 수 있도록
// Supabase Realtime(브로드캐스트+프레즌스)을 멀티플레이 전송 계층으로 사용한다.
//
// 여기 담긴 anon 키는 "공개용" 키다(클라이언트 노출을 전제로 설계됨).
// 이 전용 프로젝트에는 데이터 테이블이 없고 Realtime 브로드캐스트/프레즌스 채널만 쓰므로
// 노출돼도 유출될 데이터가 없다. Realtime WebSocket 인증은 예전부터 JWT anon 키를 쓰므로
// 모든 클라이언트 버전에서 확실히 동작하도록 anon 키(JWT)를 사용한다.
// 실제 서버(Node)가 돌아가는 환경에서는 이 설정을 쓰지 않고 Socket.IO로 동작한다.
window.BQ_NET = {
  supabaseUrl: 'https://edxftciitwqrzoqasqwn.supabase.co',
  supabaseKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVkeGZ0Y2lpdHdxcnpvcWFzcXduIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ3Mzk1NjgsImV4cCI6MjEwMDMxNTU2OH0.9_ZZ2sXIHpqDmbKxw76Kt5jDoXnFpFnLBpevFBQVCeI',
  // 월드 동작(이동·블록·발사)에 쓸 학급 전체의 초당 메시지 수.
  // Supabase는 "보낸 1건 + 받은 사람 수"로 센다 → 학생 n명 + 교사 1명이면 한 번 보낼 때 n+1건.
  // 무료 요금제 한도는 초당 100건(넘으면 연결이 끊긴다)이라 여유를 두고 60을 쓴다.
  // 무료에서는 사람이 많을수록 친구 위치가 드문드문 갱신된다(5명 약 0.5초, 10명 약 2초, 30명 약 15초).
  // 30명이 1초마다 움직이게 하려면 Pro 요금제에서 930으로 올리거나 Node 서버를 쓴다.
  BUDGET: 60,
};
