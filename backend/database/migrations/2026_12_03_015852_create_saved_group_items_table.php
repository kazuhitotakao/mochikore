<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // D-172：よく使うグループの中の項目。名前と順番だけを持ち、チェック・メモは持たない（よく使う項目と同じ、D-66）。
        // 保存し直すと丸ごと置き換えるので、日時は持たない
        Schema::create('saved_group_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('saved_group_id')->constrained()->cascadeOnDelete();
            // 項目名と同じ100文字（D-143）。同じ名前も別の項目として持つ（D-29）
            $table->string('name', 100);
            $table->unsignedInteger('sort_order');
            $table->index(['saved_group_id', 'sort_order']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('saved_group_items');
    }
};
