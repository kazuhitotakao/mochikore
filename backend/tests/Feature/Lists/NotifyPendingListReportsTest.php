<?php

namespace Tests\Feature\Lists;

use App\Models\ListReport;
use App\Models\PackingList;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Mail\Message;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Mime\Email;

class NotifyPendingListReportsTest extends ListApiTestCase
{
    public function test_未確認がなければメールを送らない(): void
    {
        Mail::spy();
        $this->artisan('reports:notify')->expectsOutput('未確認の通報はありません。')->assertSuccessful();
        Mail::shouldNotHaveReceived('raw');
    }

    public function test_未確認だけをリストごとに数え1通にまとめ確認済みにはしない(): void
    {
        Mail::spy();
        config(['app.frontend_url' => 'https://mochikore.example/']);
        $first = $this->publish(PackingList::factory()->create(['title' => 'メールへ出さないリスト名']));
        $second = $this->publish(PackingList::factory()->create());
        $reviewed = $this->publish(PackingList::factory()->create());
        foreach ([$first, $first, $second] as $list) {
            ListReport::create(['public_list_id' => $this->publicId($list), 'reason' => 'spam']);
        }
        ListReport::create(['public_list_id' => $this->publicId($reviewed), 'reason' => 'other', 'reviewed_at' => now()]);

        $this->artisan('reports:notify')->expectsOutput('未確認の通報3件を通知しました。')->assertSuccessful();
        Mail::shouldHaveReceived('raw')->once()->withArgs(function (string $body, callable $configure) use ($first, $second, $reviewed) {
            $this->assertStringContainsString('未確認の通報が3件あります。', $body);
            $this->assertStringContainsString("2件：https://mochikore.example/public/lists/{$this->publicId($first)}", $body);
            $this->assertStringContainsString("1件：https://mochikore.example/public/lists/{$this->publicId($second)}", $body);
            $this->assertStringNotContainsString("/public/lists/{$this->publicId($reviewed)}", $body);
            $this->assertStringNotContainsString($first->title, $body);
            $message = new Message(new Email);
            $configure($message);
            $this->assertSame('simasyamu@gmail.com', $message->getSymfonyMessage()->getTo()[0]->getAddress());
            $this->assertSame('【もちこれ】未確認の通報があります', $message->getSymfonyMessage()->getSubject());

            return true;
        });
        $this->assertSame(3, ListReport::whereNull('reviewed_at')->count());
    }

    public function test_確認済みだけなら通知せず公開内容の削除で通報も消える(): void
    {
        Mail::spy();
        $list = $this->publish(PackingList::factory()->create());
        ListReport::create(['public_list_id' => $this->publicId($list), 'reason' => 'other', 'reviewed_at' => now()]);
        $this->artisan('reports:notify')->assertSuccessful();
        Mail::shouldNotHaveReceived('raw');
        $list->publicList()->delete();
        $this->assertDatabaseCount('list_reports', 0);
    }

    public function test_送信失敗は失敗終了し未確認の通報を残す(): void
    {
        $list = $this->publish(PackingList::factory()->create());
        ListReport::create(['public_list_id' => $this->publicId($list), 'reason' => 'other']);
        Mail::shouldReceive('raw')->once()->andThrow(new \RuntimeException('mail unavailable'));
        $this->artisan('reports:notify')->expectsOutput('通報の通知に失敗しました。メールの設定と接続を確認してください。')->assertFailed();
        $this->assertSame(1, ListReport::whereNull('reviewed_at')->count());
    }

    public function test_通報通知は1日1回で重複起動を防ぐ(): void
    {
        $events = collect(app(Schedule::class)->events())->filter(fn ($event) => str_contains($event->command ?? '', 'reports:notify'));
        $this->assertCount(1, $events);
        $this->assertSame('0 0 * * *', $events->first()->expression);
        $this->assertTrue($events->first()->withoutOverlapping);
        $this->assertSame('Asia/Tokyo', $events->first()->timezone);
    }

    public function test_公開内容に付いていない未確認の通報は移行で確認済みにし記録は残す(): void
    {
        // D-201：D-196 の移行のときに公開をやめていたリストへの通報は、元のリストIDだけを持ち、通知から外れていた
        $unlinked = ListReport::create(['packing_list_id' => PackingList::factory()->create()->id, 'reason' => 'spam']);
        $reviewedAt = now()->subDays(3)->startOfSecond();
        $alreadyReviewed = ListReport::create(['packing_list_id' => PackingList::factory()->create()->id, 'reason' => 'other', 'reviewed_at' => $reviewedAt]);
        $public = $this->publish(PackingList::factory()->create());
        $pending = ListReport::create(['public_list_id' => $this->publicId($public), 'reason' => 'spam']);

        (require database_path('migrations/2026_12_09_134205_mark_unlinked_list_reports_reviewed.php'))->up();

        $this->assertNotNull($unlinked->fresh()->reviewed_at);
        $this->assertTrue($alreadyReviewed->fresh()->reviewed_at->equalTo($reviewedAt));
        // 公開中の通報は今までどおり未確認のまま通知する
        $this->assertNull($pending->fresh()->reviewed_at);
        $this->assertDatabaseCount('list_reports', 3);
    }
}
