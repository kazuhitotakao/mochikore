<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // D-249：繰り返し利用の項目にチェックを付けた日時と付けた人の履歴。項目ごとに新しい順で10件まで残す
        // （PackingListItemCheck::MAX_PER_ITEM）。最後のチェック（packing_list_items.last_checked_at）とは別に持つ
        Schema::create('packing_list_item_checks', function (Blueprint $table) {
            $table->id();
            // 項目を完全に消すと一緒に消える（一時削除では残し、戻したら履歴も戻る）。移動は同じ行なので残る
            $table->foreignId('packing_list_item_id')->constrained()->cascadeOnDelete();
            // 日時は Laravel の now() で入れる（MySQL は UTC のままなので、DB の既定値は使わない）
            $table->timestamp('checked_at');
            // 退会したら空にし、履歴は残す
            $table->foreignId('checked_by')->nullable()->constrained('users')->nullOnDelete();

            // 項目ごとに新しい順で読む・古いものを消す
            $table->index(['packing_list_item_id', 'checked_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('packing_list_item_checks');
    }
};
