<?php

namespace Tests\Feature;

use App\Models\PackingList;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * DBのエラーはログに残して原因を調べるが、そこに、リンクの文字・メールアドレス・項目名などの値は残さない。
 */
class DatabaseErrorLogTest extends TestCase
{
    public function test_データベースにつながらないとき、限定公開のリンクの文字をログに残さない(): void
    {
        $logged = [];
        Event::listen(function (MessageLogged $event) use (&$logged) {
            $logged[] = $event->message.' '.($event->context['exception'] ?? '');
        });
        // つながらない先に変えて、DBが止まったときと同じにする
        config(['database.connections.mysql.port' => 1]);
        DB::purge();
        $token = Str::random(PackingList::SHARE_TOKEN_LENGTH);

        $this->getJson("/api/shared/lists/{$token}")
            ->assertInternalServerError()
            ->assertJsonPath('code', 'server_error');

        $this->assertCount(1, $logged);
        $this->assertStringContainsString('`share_token` = ?', $logged[0]);
        $this->assertStringNotContainsString($token, $logged[0]);
    }
}
