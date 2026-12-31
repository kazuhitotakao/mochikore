<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // F-53・D-309：写真の読み取り（AI）1回分の記録。1人1日の回数と月の費用を数えるためと、
        // 同じ読み取りを2回登録しないため（D-308）に持つ。写真と読み取った文字は入れない（D-310）
        Schema::create('ai_requests', function (Blueprint $table) {
            // 読み取りの番号。画面へ reading_id として返し、登録するときに受け取る
            $table->id();
            // 退会したら空にし、費用の記録は残す
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('feature', 30);
            $table->string('status', 20);
            $table->string('provider', 30)->nullable();
            $table->string('model', 100)->nullable();
            $table->unsignedInteger('input_tokens')->nullable();
            $table->unsignedInteger('output_tokens')->nullable();
            // 回数と費用は分けて数える（回数に数えない回でも、費用がかかることがある）
            $table->boolean('is_counted')->default(false);
            // 実際の費用が分からない間だけ、月の額を確かめるのに使う見込み
            $table->decimal('estimated_cost_yen', 10, 4)->default(0);
            $table->decimal('cost_yen', 10, 4)->nullable();
            // 登録したリスト。リストを消しても記録は残すので、登録済みかどうかは registered_at で見る
            $table->foreignId('packing_list_id')->nullable()->constrained()->nullOnDelete();
            // 日時は Laravel の now() で入れる（MySQL は UTC のままなので、DB の既定値は使わない）
            $table->timestamp('registered_at')->nullable();
            $table->timestamps();

            // 1人1日の回数を数える
            $table->index(['user_id', 'created_at']);
            // 月の費用を合計する・13か月たった行を整理する
            $table->index('created_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_requests');
    }
};
